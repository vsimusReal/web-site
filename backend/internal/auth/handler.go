package auth

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"web-site/internal/user"
)

type Handler struct {
	UserRepository    *user.Repository
	JWTSecret         []byte
	dummyPasswordHash string
}

func NewHandler(repo *user.Repository, secret string) *Handler {
	// Match the bcrypt work of a real login when no account was found.
	dummy, err := bcrypt.GenerateFromPassword([]byte("NODUS unused login placeholder"), bcrypt.DefaultCost)
	if err != nil {
		panic(err)
	}
	return &Handler{
		UserRepository:    repo,
		JWTSecret:         []byte(secret),
		dummyPasswordHash: string(dummy),
	}
}

type loginRequest struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required"`
}

func (h *Handler) Login(c *gin.Context) {
	var req loginRequest

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "invalid request data",
		})
		return
	}

	u, passwordHash, emailVerified, err := h.UserRepository.FindByEmail(
		c.Request.Context(),
		strings.TrimSpace(req.Email),
	)

	if err != nil {
		passwordHash = h.dummyPasswordHash
	}

	passwordErr := bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(req.Password))
	if err != nil || passwordErr != nil || !emailVerified {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
		return
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": u.ID,
		"exp": jwt.NewNumericDate(time.Now().Add(24 * time.Hour)),
	})

	tokenString, err := token.SignedString(h.JWTSecret)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "could not create token",
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "login successful",
		"token":   tokenString,
		"user":    u,
	})
}
