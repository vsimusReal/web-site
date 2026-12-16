package user

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrUserAlreadyExists = errors.New("username or email already exists")

type Repository struct {
	DB *pgxpool.Pool
}

func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{DB: db}
}

func (r *Repository) FindByEmail(
	ctx context.Context,
	email string,
) (*User, string, bool, error) {
	query := `
		SELECT id, username, email, password_hash, created_at, email_verified
		FROM users
		WHERE LOWER(email) = LOWER($1)
	`

	var u User
	var passwordHash string
	var emailVerified bool

	err := r.DB.QueryRow(ctx, query, email).Scan(
		&u.ID,
		&u.Username,
		&u.Email,
		&passwordHash,
		&u.CreatedAt,
		&emailVerified,
	)

	if err != nil {
		return nil, "", false, err
	}

	return &u, passwordHash, emailVerified, nil
}

var ErrInvalidVerificationCode = errors.New("invalid or expired verification code")
var ErrResendTooSoon = errors.New("please wait before requesting another code")
var ErrDelivery = errors.New("verification email delivery failed")

// Serialize registration and verification for the same normalized address.
func lockEmail(ctx context.Context, tx pgx.Tx, email string) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, email)
	return err
}

func (r *Repository) StageRegistration(ctx context.Context, username, email, passwordHash, codeHash string, send func() error) error {
	return pgx.BeginFunc(ctx, r.DB, func(tx pgx.Tx) error {
		if err := lockEmail(ctx, tx, email); err != nil {
			return err
		}
		var taken bool
		err := tx.QueryRow(ctx, `SELECT EXISTS (
            SELECT 1 FROM users WHERE (lower(email)=$1 AND email_verified)
            OR (lower(username)=lower($2) AND lower(email)<>$1)
        )`, email, username).Scan(&taken)
		if err != nil {
			return err
		}
		if taken {
			return ErrUserAlreadyExists
		}
		_, err = tx.Exec(ctx, `DELETE FROM pending_registrations WHERE expires_at <= now()`)
		if err != nil {
			return err
		}
		result, err := tx.Exec(ctx, `INSERT INTO pending_registrations(email,username,password_hash,code_hash,expires_at)
            VALUES ($1,$2,$3,$4,now()+interval '10 minutes')
            ON CONFLICT(email) DO UPDATE SET username=excluded.username,
            password_hash=excluded.password_hash,code_hash=excluded.code_hash,
            expires_at=excluded.expires_at,sent_at=now(),attempts=0
            WHERE pending_registrations.sent_at <= now()-interval '1 minute'`, email, username, passwordHash, codeHash)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			return ErrResendTooSoon
		}
		// Roll back on delivery failure so the previous code remains usable.
		if err = send(); err != nil {
			return ErrDelivery
		}
		return nil
	})
}

func (r *Repository) VerifyEmail(ctx context.Context, email, codeHash string) error {
	verified := false
	err := pgx.BeginFunc(ctx, r.DB, func(tx pgx.Tx) error {
		if err := lockEmail(ctx, tx, email); err != nil {
			return err
		}
		var username, passwordHash string
		err := tx.QueryRow(ctx, `DELETE FROM pending_registrations
            WHERE email=$1 AND code_hash=$2 AND expires_at>clock_timestamp() AND attempts<5
            RETURNING username,password_hash`, email, codeHash).Scan(&username, &passwordHash)
		if errors.Is(err, pgx.ErrNoRows) {
			_, err = tx.Exec(ctx, `UPDATE pending_registrations SET attempts=attempts+1
                WHERE email=$1 AND attempts<5 AND expires_at>clock_timestamp()`, email)
			return err
		}
		if err != nil {
			return err
		}
		// Upgrade legacy unverified users in place, preserving their IDs.
		result, err := tx.Exec(ctx, `INSERT INTO users(username,email,password_hash,email_verified)
            VALUES ($1,$2,$3,TRUE)
            ON CONFLICT (lower(email)) DO UPDATE SET username=excluded.username,
            password_hash=excluded.password_hash,email_verified=TRUE,updated_at=now(),
            email_verification_code_hash=NULL,email_verification_expires_at=NULL,
            email_verification_sent_at=NULL,email_verification_attempts=0
            WHERE NOT users.email_verified`, username, email, passwordHash)
		var dbErr *pgconn.PgError
		if errors.As(err, &dbErr) && dbErr.Code == "23505" {
			return ErrUserAlreadyExists
		}
		if err != nil {
			return err
		}
		verified = result.RowsAffected() == 1
		return nil
	})
	if err != nil {
		return err
	}
	if !verified {
		return ErrInvalidVerificationCode
	}
	return nil
}
