package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/joho/godotenv"

	"strings"
	"web-site/internal/auth"
	"web-site/internal/database"
	"web-site/internal/emailclient"
	"web-site/internal/middleware"
	"web-site/internal/resources"
	"web-site/internal/user"
	"web-site/internal/workspace"
)

func main() {
	// Загружаем настройки из .env
	if err := godotenv.Load(); err != nil {
		log.Println("Файл .env не найден, используем переменные окружения")
	}

	// Получаем адрес базы данных
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		log.Fatal("DATABASE_URL не задан")
	}

	// Подключаемся к PostgreSQL
	pool, err := database.Connect(databaseURL)
	if err != nil {
		log.Fatal("Не удалось подключиться к базе данных:", err)
	}
	defer pool.Close()

	log.Println("Успешное подключение к PostgreSQL!")

	// Создаём HTTP-сервер
	router := gin.Default()
	router.SetTrustedProxies(nil)
	// Only the internal Docker network reaches this listener. Caddy replaces X-Forwarded-For.
	if os.Getenv("NODUS_BEHIND_CADDY") == "true" {
		router.RemoteIPHeaders = []string{"X-Forwarded-For"}
		if err := router.SetTrustedProxies([]string{"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"}); err != nil {
			log.Fatal(err)
		}
	}
	router.Use(func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		for _, allowed := range strings.Split(os.Getenv("CORS_ORIGINS"), ",") {
			if origin != "" && origin == strings.TrimSpace(allowed) {
				c.Header("Access-Control-Allow-Origin", origin)
				c.Header("Vary", "Origin")
				c.Header("Access-Control-Allow-Headers", "Authorization, Content-Type")
				c.Header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
				break
			}
		}
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	})
	// Создаём объекты для работы с пользователями
	userRepository := user.NewRepository(pool)
	emailServiceURL := os.Getenv("EMAIL_SERVICE_URL")
	internalToken := os.Getenv("INTERNAL_API_TOKEN")

	if emailServiceURL == "" || internalToken == "" {
		log.Fatal("EMAIL_SERVICE_URL или INTERNAL_API_TOKEN не заданы")
	}

	emailClient := emailclient.NewClient(emailServiceURL, internalToken)

	verificationSecret := os.Getenv("VERIFICATION_SECRET")

	if verificationSecret == "" {
		log.Fatal("VERIFICATION_SECRET не задан")
	}

	userService := user.NewService(
		userRepository,
		emailClient,
		verificationSecret,
	)

	userHandler := user.NewHandler(userService)

	workspaceRepository := workspace.NewRepository(pool)
	workspaceService := workspace.NewService(workspaceRepository)
	workspaceHandler := workspace.NewHandler(workspaceService)

	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		log.Fatal("JWT_SECRET не задан")
	}

	authHandler := auth.NewHandler(userRepository, jwtSecret)

	router.POST("/login", middleware.LimitAuthRequests(20), authHandler.Login)

	// Регистрируем маршрут
	router.POST("/register", middleware.LimitAuthRequests(8), userHandler.Register)

	router.POST("/verify-email", middleware.LimitAuthRequests(30), userHandler.VerifyEmail)

	protected := router.Group("/")
	protected.Use(middleware.AuthRequired(jwtSecret))

	protected.POST("/workspaces", workspaceHandler.Create)

	workspaceRoutes := protected.Group("/workspaces/:id")
	workspaceRoutes.Use(workspace.RequireWorkspaceMember(workspaceRepository))

	workspaceRoutes.POST("/members", workspaceHandler.AddMember)
	workspaceRoutes.DELETE("/members/:userID", workspaceHandler.RemoveMember)
	resources.Handler{DB: pool}.Register(protected, workspaceRoutes)

	protected.GET("/profile", func(c *gin.Context) {
		var id, username, email string
		if err := pool.QueryRow(c.Request.Context(), `SELECT id::text,username,email FROM users WHERE id::text=$1`, c.GetString("userID")).Scan(&id, &username, &email); err != nil {
			c.JSON(404, gin.H{"error": "user not found"})
			return
		}
		c.JSON(200, gin.H{"id": id, "username": username, "email": email})
	})

	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status": "ok",
			"app":    "teamspace-backend",
		})
	})

	// Проверяем соединение с базой
	router.GET("/db-health", func(c *gin.Context) {
		if err := pool.Ping(c.Request.Context()); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"status": "database error",
			})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"status": "database connected",
		})
	})

	log.Println("Сервер запускается на порту 8080")
	address := os.Getenv("NODUS_LISTEN")
	if address == "" {
		address = "127.0.0.1:8080"
	}
	if err := router.Run(address); err != nil {
		log.Fatal(err)
	}

}
