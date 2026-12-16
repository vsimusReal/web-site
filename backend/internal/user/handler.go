package user

import (
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	Service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{Service: service}
}

type registerRequest struct {
	Username string `json:"username" binding:"required"`
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required"`
}

func (h *Handler) Register(c *gin.Context) {
	var req registerRequest

	// Читаем JSON из запроса
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Println("JSON binding error:", err)

		c.JSON(http.StatusBadRequest, gin.H{
			"error": err.Error(),
		})
		return
	}

	// Вызываем логику регистрации
	err := h.Service.Register(
		c.Request.Context(),
		req.Username,
		req.Email,
		req.Password,
	)

	if err != nil {
		if errors.Is(err, ErrDelivery) {
			c.JSON(http.StatusBadGateway, gin.H{"error": "Не удалось отправить код. Попробуйте ещё раз."})
			return
		}
		if errors.Is(err, ErrResendTooSoon) {
			c.JSON(http.StatusTooManyRequests, gin.H{"error": "Код уже отправлен. Повторите запрос через минуту."})
			return
		}
		if errors.Is(err, ErrUserAlreadyExists) {
			c.JSON(http.StatusConflict, gin.H{
				"error": "username or email already exists",
			})
			return
		}

		if err.Error() == "username must be between 3 and 32 characters" ||
			err.Error() == "password must be at least 8 characters" {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": err.Error(),
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "could not create user",
		})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message": "verification code sent",
	})
}

type verifyEmailRequest struct {
	Email string `json:"email" binding:"required,email"`
	Code  string `json:"code" binding:"required,len=6"`
}

func (h *Handler) VerifyEmail(c *gin.Context) {
	var req verifyEmailRequest

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "invalid request",
		})
		return
	}

	err := h.Service.VerifyEmail(
		c.Request.Context(),
		req.Email,
		req.Code,
	)

	if err != nil {
		if errors.Is(err, ErrUserAlreadyExists) {
			c.JSON(http.StatusConflict, gin.H{"error": "Имя уже занято. Вернитесь к регистрации и выберите другое."})
			return
		}
		if errors.Is(err, ErrInvalidVerificationCode) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "invalid or expired verification code",
			})
			return
		}

		if strings.Contains(err.Error(), "verification code") {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": err.Error(),
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "could not verify email",
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "email successfully verified",
	})
}
