-- name: ListProjects :many
SELECT id, name, description, time_zone, allowed_domains,
	EXISTS (SELECT 1 FROM project_pictures WHERE project_id = id) AS has_picture
FROM projects ORDER BY number;

-- name: FindProject :one
SELECT id, name, description, time_zone, allowed_domains,
	EXISTS (SELECT 1 FROM project_pictures WHERE project_id = id) AS has_picture
FROM projects WHERE id = ?;

-- name: CreateProject :exec
INSERT INTO projects (id, name, description, time_zone, allowed_domains)
VALUES (@id, @name, @description, @time_zone, @allowed_domains);

-- name: ChangeProject :exec
UPDATE projects
SET name = @name, description = @description, time_zone = @time_zone, allowed_domains = @allowed_domains
WHERE id = @id;

-- name: EraseProject :execrows
DELETE FROM projects WHERE id = ?;

-- name: SetPicture :execrows
INSERT INTO project_pictures (project_id, content) SELECT id, @content FROM projects WHERE id = @id
ON CONFLICT (project_id) DO UPDATE SET content = excluded.content;

-- name: FindPicture :one
SELECT content FROM projects LEFT JOIN project_pictures ON project_id = id WHERE id = ?;

-- name: DeletePicture :exec
DELETE FROM project_pictures WHERE project_id = ?;
