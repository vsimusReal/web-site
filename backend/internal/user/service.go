package user

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"web-site/internal/emailclient"
	"web-site/internal/verification"
)

type Service struct {
	Repository         *Repository
	EmailClient        *emailclient.Client
	VerificationSecret string
}

func NewService(
	repository *Repository,
	emailClient *emailclient.Client,
	verificationSecret string,
) *Service {
	return &Service{
		Repository:         repository,
		EmailClient:        emailClient,
		VerificationSecret: verificationSecret,
	}
}

func (s *Service) Register(
	ctx context.Context,
	username string,
	email string,
	password string,
) error {
	username = strings.TrimSpace(username)
	email = strings.ToLower(strings.TrimSpace(email))

	if utf8.RuneCountInString(username) < 3 || utf8.RuneCountInString(username) > 32 {
		return errors.New("username must be between 3 and 32 characters")
	}

	if len(password) < 8 {
		return errors.New("password must be at least 8 characters")
	}

	passwordHash, err := bcrypt.GenerateFromPassword(
		[]byte(password),
		bcrypt.DefaultCost,
	)
	if err != nil {
		return err
	}

	code, err := verification.GenerateVerificationCode()
	if err != nil {
		return err
	}
	hash := verification.HashVerificationCode(code, s.VerificationSecret)
	return s.Repository.StageRegistration(ctx, username, email, string(passwordHash), hash, func() error {
		return s.EmailClient.SendVerificationEmail(email, code)
	})
}

func (s *Service) VerifyEmail(
	ctx context.Context,
	email string,
	code string,
) error {
	email = strings.ToLower(strings.TrimSpace(email))
	code = strings.TrimSpace(code)

	if len(code) != 6 {
		return errors.New("verification code must contain 6 digits")
	}

	for _, char := range code {
		if char < '0' || char > '9' {
			return errors.New("verification code must contain only digits")
		}
	}

	codeHash := verification.HashVerificationCode(
		code,
		s.VerificationSecret,
	)

	return s.Repository.VerifyEmail(ctx, email, codeHash)
}
