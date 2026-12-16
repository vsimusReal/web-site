package middleware

import (
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// LimitAuthRequests limits each direct client address in one-minute windows.
// The map has a fixed upper bound and is cleared at the start of each window.
func LimitAuthRequests(maxRequests int) gin.HandlerFunc {
	var mu sync.Mutex
	deadline := time.Now().Add(time.Minute)
	counts := make(map[string]int)

	return func(c *gin.Context) {
		address := c.ClientIP()
		mu.Lock()
		now := time.Now()
		if !now.Before(deadline) {
			clear(counts)
			deadline = now.Add(time.Minute)
		}
		count := counts[address]
		allowed := count < maxRequests && (count > 0 || len(counts) < 4096)
		retryAfter := (deadline.Sub(now) + time.Second - 1) / time.Second
		if allowed {
			counts[address] = count + 1
		}
		mu.Unlock()

		if !allowed {
			c.Header("Retry-After", strconv.FormatInt(int64(retryAfter), 10))
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "too many requests, try again later"})
			return
		}

		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
		c.Next()
	}
}
