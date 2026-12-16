package middleware

import (
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAuthRequired(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/", AuthRequired("test-secret"), func(c *gin.Context) { c.Status(200) })
	valid, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "user", "exp": time.Now().Add(time.Hour).Unix()}).SignedString([]byte("test-secret"))
	expired, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "user", "exp": time.Now().Add(-time.Hour).Unix()}).SignedString([]byte("test-secret"))
	for _, tc := range []struct {
		header string
		want   int
	}{{"", 401}, {"Bearer invalid", 401}, {"Bearer " + expired, 401}, {"Bearer " + valid, 200}} {
		w := httptest.NewRecorder()
		q := httptest.NewRequest("GET", "/", nil)
		q.Header.Set("Authorization", tc.header)
		r.ServeHTTP(w, q)
		if w.Code != tc.want {
			t.Errorf("got %d want %d", w.Code, tc.want)
		}
	}
}
