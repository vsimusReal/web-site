package workspace

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	DB *pgxpool.Pool
}

func NewRepository(db *pgxpool.Pool) *Repository {
	return &Repository{DB: db}
}

// Create создаёт рабочее пространство
// и добавляет создателя в участники с ролью owner.
func (r *Repository) Create(
	ctx context.Context,
	name string,
	userID string, id string, description string,
) (*Workspace, error) {
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	query := `
		INSERT INTO workspaces (name, created_by, id, description)
		VALUES ($1, $2, coalesce(nullif($3,'')::uuid,gen_random_uuid()), $4)
		RETURNING id, name, created_by, created_at
	`

	var w Workspace

	err = tx.QueryRow(ctx, query, name, userID, id, description).Scan(
		&w.ID,
		&w.Name,
		&w.CreatedBy,
		&w.CreatedAt,
	)
	if err != nil {
		return nil, err
	}

	memberQuery := `
		INSERT INTO workspace_members (workspace_id, user_id, role)
		VALUES ($1, $2, 'owner')
	`

	_, err = tx.Exec(ctx, memberQuery, w.ID, userID)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &w, nil
}

func (r *Repository) AddMember(
	ctx context.Context,
	workspaceID string,
	userID string,
) error {
	query := `
		INSERT INTO workspace_members (workspace_id, user_id, role)
		VALUES ($1, $2, 'member')
	`

	_, err := r.DB.Exec(ctx, query, workspaceID, userID)
	return err
}

func (r *Repository) RemoveMember(
	ctx context.Context,
	workspaceID string,
	userID string,
) error {
	query := `
		DELETE FROM workspace_members
		WHERE workspace_id = $1 AND user_id = $2 AND role != 'owner'
	`

	result, err := r.DB.Exec(ctx, query, workspaceID, userID)
	if err != nil {
		return err
	}

	if result.RowsAffected() == 0 {
		return errors.New("member not found or cannot remove owner")
	}

	return nil
}

func (r *Repository) GetMemberRole(
	ctx context.Context,
	workspaceID string,
	userID string,
) (string, error) {
	var role string

	query := `
		SELECT role
		FROM workspace_members
		WHERE workspace_id = $1 AND user_id = $2
	`

	err := r.DB.QueryRow(ctx, query, workspaceID, userID).Scan(&role)
	return role, err
}

var ErrUserNotFound = errors.New("user not found")

func (r *Repository) FindUserIDByIdentifier(
	ctx context.Context,
	identifier string,
) (string, error) {
	var userID string

	query := `
		SELECT id
		FROM users
		WHERE email_verified AND (LOWER(username) = LOWER($1)
		   OR LOWER(email) = LOWER($1))
	`

	err := r.DB.QueryRow(ctx, query, identifier).Scan(&userID)

	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUserNotFound
	}

	return userID, err
}
