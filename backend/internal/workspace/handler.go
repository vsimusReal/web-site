package workspace

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	Service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{Service: service}
}

type createWorkspaceRequest struct {
	Description string `json:"description" binding:"max=2000"`
	ID          string `json:"id" binding:"omitempty,uuid"`
	Name        string `json:"name" binding:"required"`
}

func (h *Handler) Create(c *gin.Context) {
	var req createWorkspaceRequest

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "workspace name is required",
		})
		return
	}

	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "user not authenticated",
		})
		return
	}

	id, ok := userID.(string)
	if !ok || id == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "invalid user ID",
		})
		return
	}

	workspace, err := h.Service.Create(
		c.Request.Context(),
		req.Name,
		id, req.ID, req.Description,
	)
	if err != nil {
		if errors.Is(err, ErrInvalidWorkspaceName) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": err.Error(),
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "could not create workspace",
		})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message":   "workspace created successfully",
		"workspace": workspace,
	})
}

type addMemberRequest struct {
	Identifier string `json:"identifier" binding:"required"`
}

func (h *Handler) AddMember(c *gin.Context) {
	workspaceID := c.Param("id")

	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	var req addMemberRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "login or email is required"})
		return
	}

	requesterID, ok := userID.(string)
	if !ok || requesterID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user ID"})
		return
	}

	err := h.Service.AddMember(
		c.Request.Context(),
		workspaceID,
		requesterID,
		req.Identifier,
	)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
			return
		}

		if err.Error() == "only workspace owner can add members" ||
			err.Error() == "you are not a member of this workspace" {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{"error": "could not add member"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "member added successfully"})
}

func (h *Handler) RemoveMember(c *gin.Context) {
	workspaceID := c.Param("id")
	memberID := c.Param("userID")

	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	requesterID, ok := userID.(string)
	if !ok || requesterID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user ID"})
		return
	}

	err := h.Service.RemoveMember(
		c.Request.Context(),
		workspaceID,
		requesterID,
		memberID,
	)
	if err != nil {
		if err.Error() == "only workspace owner can remove members" ||
			err.Error() == "you are not a member of this workspace" {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{"error": "could not remove member"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "member removed successfully"})
}
