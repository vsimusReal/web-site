package resources

import (
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"strings"
)

type Handler struct{ DB *pgxpool.Pool }

func fail(c *gin.Context, status int, message string) { c.JSON(status, gin.H{"error": message}) }
func (h Handler) one(c *gin.Context, status int, query string, args ...any) {
	var data json.RawMessage
	err := h.DB.QueryRow(c.Request.Context(), query, args...).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(c, 404, "not found")
		return
	}
	if err != nil {
		fail(c, 500, "database error")
		return
	}
	c.Data(status, "application/json", data)
}
func owner(c *gin.Context) bool {
	if c.GetString("workspaceRole") != "owner" {
		fail(c, 403, "owner required")
		return false
	}
	return true
}
func (h Handler) Register(p, w *gin.RouterGroup) {
	p.GET("/workspaces", func(c *gin.Context) {
		h.one(c, 200, `SELECT coalesce(jsonb_agg(to_jsonb(w)||jsonb_build_object('role',m.role) ORDER BY w.created_at DESC),'[]') FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id::text=$1`, c.GetString("userID"))
	})
	w.GET("", func(c *gin.Context) {
		h.one(c, 200, `SELECT to_jsonb(w)||jsonb_build_object('role',$2::text) FROM workspaces w WHERE id::text=$1`, c.Param("id"), c.GetString("workspaceRole"))
	})
	w.GET("/members", func(c *gin.Context) {
		h.one(c, 200, `SELECT coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object('username',u.username)),'[]') FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id::text=$1`, c.Param("id"))
	})
	w.PATCH("", func(c *gin.Context) {
		if !owner(c) {
			return
		}
		var b struct {
			Name          *string `json:"name" binding:"omitempty,max=100"`
			RetentionDays *int    `json:"retention_days"`
			Rules         *string `json:"rules" binding:"omitempty,max=20000"`
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10)
		if c.ShouldBindJSON(&b) != nil || (b.Name == nil && b.RetentionDays == nil && b.Rules == nil) || (b.Name != nil && strings.TrimSpace(*b.Name) == "") || (b.RetentionDays != nil && (*b.RetentionDays < 0 || *b.RetentionDays > 3650)) {
			fail(c, 400, "invalid workspace settings")
			return
		}
		if b.Name != nil {
			trimmed := strings.TrimSpace(*b.Name)
			b.Name = &trimmed
		}
		h.one(c, 200, `UPDATE workspaces SET name=coalesce($2,name),retention_days=coalesce($3,retention_days),rules=coalesce($4,rules) WHERE id::text=$1 RETURNING to_jsonb(workspaces)`, c.Param("id"), b.Name, b.RetentionDays, b.Rules)
	})
	w.DELETE("", func(c *gin.Context) {
		if !owner(c) {
			return
		}
		r, e := h.DB.Exec(c.Request.Context(), `DELETE FROM workspaces WHERE id::text=$1 AND NOT EXISTS(SELECT 1 FROM files WHERE workspace_id::text=$1)`, c.Param("id"))
		if e != nil {
			fail(c, 500, "database error")
			return
		}
		if r.RowsAffected() == 0 {
			fail(c, 409, "delete workspace files first")
			return
		}
		c.Status(204)
	})
	for _, table := range []string{"notes", "diagrams", "tasks"} {
		h.crud(w, table)
	}
	w.GET("/files", func(c *gin.Context) {
		h.one(c, 200, `SELECT coalesce(jsonb_agg(to_jsonb(f)-'object_key' ORDER BY created_at DESC),'[]') FROM files f WHERE workspace_id::text=$1`, c.Param("id"))
	})
	w.POST("/files", h.upload)
	w.GET("/files/:item/download", h.download)
	w.DELETE("/files/:item", h.deleteFile)
	w.POST("/diagrams/recognize", h.recognize)
}

type payload struct {
	ID      string          `json:"id" binding:"omitempty,uuid"`
	Title   *string         `json:"title"`
	Content *string         `json:"content"`
	Data    json.RawMessage `json:"data"`
	Source  *string         `json:"source_file_id"`
	Status  *string         `json:"status"`
}

func (h Handler) crud(w *gin.RouterGroup, t string) {
	path := "/" + t
	w.GET(path, func(c *gin.Context) {
		h.one(c, 200, `SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY created_at DESC),'[]') FROM `+t+` x WHERE workspace_id::text=$1`, c.Param("id"))
	})
	w.GET(path+"/:item", func(c *gin.Context) {
		h.one(c, 200, `SELECT to_jsonb(x) FROM `+t+` x WHERE workspace_id::text=$1 AND id::text=$2`, c.Param("id"), c.Param("item"))
	})
	for _, create := range []bool{true, false} {
		handler := func(c *gin.Context) {
			if t == "tasks" && !owner(c) {
				return
			}
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
			var b payload
			if c.ShouldBindJSON(&b) != nil || (create && b.Title == nil) || (b.Title != nil && (strings.TrimSpace(*b.Title) == "" || len([]rune(*b.Title)) > 200)) {
				fail(c, 400, "invalid payload")
				return
			}
			if b.Status != nil && *b.Status != "todo" && *b.Status != "in_progress" && *b.Status != "review" && *b.Status != "done" {
				fail(c, 400, "invalid status")
				return
			}
			if len(b.Data) > 0 {
				var obj map[string]any
				if json.Unmarshal(b.Data, &obj) != nil || obj == nil {
					fail(c, 400, "data must be an object")
					return
				}
			}
			if t == "diagrams" && b.Source != nil {
				var ok bool
				err := h.DB.QueryRow(c.Request.Context(), `SELECT EXISTS(SELECT 1 FROM files WHERE id::text=$1 AND workspace_id::text=$2)`, *b.Source, c.Param("id")).Scan(&ok)
				if err != nil || !ok {
					fail(c, 400, "invalid source file")
					return
				}
			}
			args := []any{c.Param("id"), c.GetString("userID"), b.Title}
			cols := "title"
			vals := "$3"
			sets := "title=coalesce($3,title)"
			if t == "diagrams" {
				cols += ",data,source_file_id"
				vals += ",coalesce($4::jsonb,'{}'),$5::uuid"
				sets += ",data=coalesce($4::jsonb,data),source_file_id=coalesce($5::uuid,source_file_id)"
				var data any
				if len(b.Data) > 0 {
					data = string(b.Data)
				}
				args = append(args, data, b.Source)
			} else {
				cols += ",content"
				vals += ",coalesce($4,'')"
				sets += ",content=coalesce($4,content)"
				args = append(args, b.Content)
				if t == "tasks" {
					cols += ",status"
					vals += ",coalesce($5,'todo')"
					sets += ",status=coalesce($5,status)"
					args = append(args, b.Status)
				}
			}
			if create {
				args = append(args, b.ID)
				idArg := "$5"
				if len(args) == 6 {
					idArg = "$6"
				}
				h.one(c, 201, `INSERT INTO `+t+` (workspace_id,author_id,`+cols+`,id) VALUES ($1::uuid,$2::uuid,`+vals+`,coalesce(nullif(`+idArg+`,'')::uuid,gen_random_uuid())) RETURNING to_jsonb(`+t+`)`, args...)
			} else {
				args = append(args, c.Param("item"))
				placeholder := "$5"
				if len(args) == 6 {
					placeholder = "$6"
				}
				h.one(c, 200, `UPDATE `+t+` SET `+sets+`,updated_at=now() WHERE workspace_id::text=$1 AND id::text=`+placeholder+` AND $2::text IS NOT NULL RETURNING to_jsonb(`+t+`)`, args...)
			}
		}
		if create {
			w.POST(path, handler)
		} else {
			w.PATCH(path+"/:item", handler)
		}
	}
	w.DELETE(path+"/:item", func(c *gin.Context) {
		if t == "tasks" && !owner(c) {
			return
		}
		r, e := h.DB.Exec(c.Request.Context(), `DELETE FROM `+t+` WHERE workspace_id::text=$1 AND id::text=$2`, c.Param("id"), c.Param("item"))
		if e != nil {
			fail(c, 500, "database error")
			return
		}
		if r.RowsAffected() == 0 {
			fail(c, 404, "not found")
			return
		}
		c.Status(204)
	})
}
