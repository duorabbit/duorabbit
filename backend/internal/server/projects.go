package server

import (
	"context"
	"fmt"

	"github.com/duorabbit/duorabbit/backend/internal/project"
	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

func (a api) ListProjects(
	ctx context.Context, _ contract.ListProjectsRequestObject,
) (contract.ListProjectsResponseObject, error) {
	projects, err := a.projects.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("list the projects: %w", err)
	}
	list := make(contract.ListProjects200JSONResponse, len(projects))
	for i, p := range projects {
		list[i] = asContract(p)
	}
	return list, nil
}

func (a api) CreateProject(
	ctx context.Context, request contract.CreateProjectRequestObject,
) (contract.CreateProjectResponseObject, error) {
	created, err := a.projects.Create(ctx, project.Settings(*request.Body))
	if err != nil {
		return nil, fmt.Errorf("create a project: %w", err)
	}
	return contract.CreateProject201JSONResponse(asContract(created)), nil
}

func (a api) GetProject(
	ctx context.Context, request contract.GetProjectRequestObject,
) (contract.GetProjectResponseObject, error) {
	found, err := a.projects.Find(ctx, request.Id)
	if err != nil {
		return nil, fmt.Errorf("get a project: %w", err)
	}
	return contract.GetProject200JSONResponse(asContract(found)), nil
}

func (a api) ChangeProject(
	ctx context.Context, request contract.ChangeProjectRequestObject,
) (contract.ChangeProjectResponseObject, error) {
	changed, err := a.projects.Change(ctx, request.Id, project.Settings(*request.Body))
	if err != nil {
		return nil, fmt.Errorf("change a project: %w", err)
	}
	return contract.ChangeProject200JSONResponse(asContract(changed)), nil
}

func (a api) EraseProject(
	ctx context.Context, request contract.EraseProjectRequestObject,
) (contract.EraseProjectResponseObject, error) {
	if err := a.projects.Erase(ctx, request.Id); err != nil {
		return nil, fmt.Errorf("erase a project: %w", err)
	}
	return contract.EraseProject204Response{}, nil
}

func asContract(p project.Project) contract.Project {
	return contract.Project{
		Id:             p.ID,
		Name:           p.Name,
		Description:    p.Description,
		TimeZone:       p.TimeZone,
		AllowedDomains: p.AllowedDomains,
		HasPicture:     p.HasPicture,
	}
}
