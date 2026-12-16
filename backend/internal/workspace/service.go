package workspace

import (
	"context"
	"errors"
	"strings"
)

var ErrInvalidWorkspaceName = errors.New("invalid workspace name")

type Service struct {
	Repository *Repository
}

func NewService(repository *Repository) *Service {
	return &Service{
		Repository: repository,
	}
}

func (s *Service) Create(
	ctx context.Context,
	name string,
	userID string, id string, description string,
) (*Workspace, error) {
	name = strings.TrimSpace(name)

	if name == "" {
		return nil, ErrInvalidWorkspaceName
	}

	if len(name) > 100 {
		return nil, ErrInvalidWorkspaceName
	}

	if userID == "" {
		return nil, errors.New("user ID is required")
	}

	return s.Repository.Create(ctx, name, userID, id, description)
}

func (s *Service) AddMember(
	ctx context.Context,
	workspaceID string,
	requesterID string,
	identifier string,
) error {
	if workspaceID == "" || requesterID == "" || strings.TrimSpace(identifier) == "" {
		return errors.New("workspace ID, requester ID and user identifier are required")
	}

	role, err := s.Repository.GetMemberRole(ctx, workspaceID, requesterID)
	if err != nil {
		return errors.New("you are not a member of this workspace")
	}

	if role != "owner" {
		return errors.New("only workspace owner can add members")
	}

	memberID, err := s.Repository.FindUserIDByIdentifier(ctx, strings.TrimSpace(identifier))
	if err != nil {
		return err
	}

	return s.Repository.AddMember(ctx, workspaceID, memberID)
}

func (s *Service) RemoveMember(
	ctx context.Context,
	workspaceID string,
	requesterID string,
	memberID string,
) error {
	role, err := s.Repository.GetMemberRole(
		ctx,
		workspaceID,
		requesterID,
	)
	if err != nil {
		return errors.New("you are not a member of this workspace")
	}

	if role != "owner" {
		return errors.New("only workspace owner can remove members")
	}

	return s.Repository.RemoveMember(
		ctx,
		workspaceID,
		memberID,
	)
}
