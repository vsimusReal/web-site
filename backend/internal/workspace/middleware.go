package workspace

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func RequireWorkspaceMember(repository *Repository) gin.HandlerFunc {
	return func(c *gin.Context) {
		workspaceID := c.Param("id")

		userID, exists := c.Get("userID")
		if !exists {
			c.JSON(http.StatusUnauthorized, gin.H{
				"error": "unauthorized",
			})
			c.Abort()
			return
		}

		id, ok := userID.(string)
		if !ok || id == "" {
			c.JSON(http.StatusUnauthorized, gin.H{
				"error": "invalid user ID",
			})
			c.Abort()
			return
		}

		role, err := repository.GetMemberRole(
			c.Request.Context(),
			workspaceID,
			id,
		)

		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusForbidden, gin.H{
				"error": "you are not a member of this workspace",
			})
			c.Abort()
			return
		}

		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"error": "could not check workspace access",
			})
			c.Abort()
			return
		}

		c.Set("workspaceRole", role)
		c.Next()
	}
}
