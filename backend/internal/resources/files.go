package resources

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"github.com/gin-gonic/gin"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const bucket = "teamspace"
const maxFile = 20 << 20

func storage(ctx context.Context) (*minio.Client, error) {
	m, e := minio.New(os.Getenv("MINIO_ENDPOINT"), &minio.Options{Creds: credentials.NewStaticV4(os.Getenv("MINIO_ACCESS_KEY"), os.Getenv("MINIO_SECRET_KEY"), ""), Secure: os.Getenv("MINIO_TLS") == "true"})
	if e != nil {
		return nil, e
	}
	ok, e := m.BucketExists(ctx, bucket)
	if e != nil {
		return nil, e
	}
	if !ok {
		e = m.MakeBucket(ctx, bucket, minio.MakeBucketOptions{})
		if e != nil {
			ok, _ = m.BucketExists(ctx, bucket)
			if !ok {
				return nil, e
			}
		}
	}
	return m, nil
}
func readFile(c *gin.Context) ([]byte, string, string, bool) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxFile+65536)
	f, header, e := c.Request.FormFile("file")
	if c.Request.MultipartForm != nil {
		defer c.Request.MultipartForm.RemoveAll()
	}
	if e != nil {
		fail(c, 400, "invalid file or size limit exceeded")
		return nil, "", "", false
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, maxFile+1))
	if e != nil || len(b) == 0 || len(b) > maxFile {
		fail(c, 400, "invalid file size")
		return nil, "", "", false
	}
	return b, filepath.Base(header.Filename), http.DetectContentType(b), true
}
func (h Handler) upload(c *gin.Context) {
	b, name, typ, ok := readFile(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	m, e := storage(ctx)
	if e != nil {
		fail(c, 503, "storage unavailable")
		return
	}
	var rnd [24]byte
	if _, e = rand.Read(rnd[:]); e != nil {
		fail(c, 500, "random source unavailable")
		return
	}
	key := c.Param("id") + "/" + hex.EncodeToString(rnd[:])
	_, e = m.PutObject(ctx, bucket, key, bytes.NewReader(b), int64(len(b)), minio.PutObjectOptions{ContentType: typ})
	if e != nil {
		fail(c, 502, "upload failed")
		return
	}
	var data json.RawMessage
	e = h.DB.QueryRow(ctx, `INSERT INTO files(workspace_id,author_id,name,object_key,size,content_type) VALUES($1,$2,$3,$4,$5,$6) RETURNING to_jsonb(files)-'object_key'`, c.Param("id"), c.GetString("userID"), name, key, len(b), typ).Scan(&data)
	if e != nil {
		cleanup, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = m.RemoveObject(cleanup, bucket, key, minio.RemoveObjectOptions{})
		fail(c, 500, "metadata save failed")
		return
	}
	c.Data(201, "application/json", data)
}
func (h Handler) download(c *gin.Context) {
	ctx := c.Request.Context()
	var key, name string
	if e := h.DB.QueryRow(ctx, `SELECT object_key,name FROM files WHERE workspace_id::text=$1 AND id::text=$2`, c.Param("id"), c.Param("item")).Scan(&key, &name); e != nil {
		fail(c, 404, "file not found")
		return
	}
	m, e := storage(ctx)
	if e != nil {
		fail(c, 503, "storage unavailable")
		return
	}
	obj, e := m.GetObject(ctx, bucket, key, minio.GetObjectOptions{})
	if e != nil {
		fail(c, 502, "download failed")
		return
	}
	defer obj.Close()
	stat, e := obj.Stat()
	if e != nil {
		fail(c, 502, "download failed")
		return
	}
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	c.DataFromReader(200, stat.Size, "application/octet-stream", obj, nil)
}
func (h Handler) deleteFile(c *gin.Context) {
	ctx := c.Request.Context()
	var key, authorID string
	if e := h.DB.QueryRow(ctx, `SELECT object_key, author_id::text FROM files WHERE workspace_id::text=$1 AND id::text=$2`, c.Param("id"), c.Param("item")).Scan(&key, &authorID); e != nil {
		fail(c, 404, "file not found")
		return
	}
	if c.GetString("workspaceRole") != "owner" && authorID != c.GetString("userID") {
		fail(c, http.StatusForbidden, "only the file author or workspace owner can delete it")
		return
	}

	m, e := storage(ctx)
	if e != nil {
		fail(c, 503, "storage unavailable")
		return
	}
	if e = m.RemoveObject(ctx, bucket, key, minio.RemoveObjectOptions{}); e != nil {
		fail(c, 502, "delete failed")
		return
	}
	if _, e = h.DB.Exec(ctx, `DELETE FROM files WHERE workspace_id::text=$1 AND id::text=$2`, c.Param("id"), c.Param("item")); e != nil {
		fail(c, 500, "metadata delete failed; retry")
		return
	}
	c.Status(204)
}
func (h Handler) recognize(c *gin.Context) {
	b, name, typ, ok := readFile(c)
	if !ok {
		return
	}
	if typ != "image/png" && typ != "image/jpeg" {
		fail(c, 400, "PNG or JPEG required")
		return
	}
	url := os.Getenv("ML_SERVICE_URL")
	if url == "" {
		fail(c, 503, "ML service not configured")
		return
	}
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, e := w.CreateFormFile("file", name)
	if e != nil {
		fail(c, 500, "multipart error")
		return
	}
	_, _ = part.Write(b)
	_ = w.Close()
	req, e := http.NewRequestWithContext(c.Request.Context(), "POST", url, &buf)
	if e != nil {
		fail(c, 500, "invalid ML URL")
		return
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	if token := os.Getenv("ML_API_TOKEN"); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	client := http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		fail(c, 502, "ML unavailable")
		return
	}
	defer res.Body.Close()
	if res.StatusCode == 400 || res.StatusCode == 413 || res.StatusCode == 422 {
		fail(c, 400, "invalid recognition image")
		return
	}
	data, e := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	var result map[string]any
	if e != nil || res.StatusCode != 200 || json.Unmarshal(data, &result) != nil || result == nil {
		fail(c, 502, "invalid ML response")
		return
	}
	c.Data(200, "application/json", data)
}
