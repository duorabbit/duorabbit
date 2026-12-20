-- name: ListProjects :many
SELECT id, name, description, time_zone, allowed_domains FROM projects ORDER BY number;

-- name: FindProject :one
SELECT id, name, description, time_zone, allowed_domains FROM projects WHERE id = ?;

-- name: CreateProject :exec
INSERT INTO projects (id, name, description, time_zone, allowed_domains)
VALUES (@id, @name, @description, @time_zone, @allowed_domains);

-- name: ChangeProject :exec
UPDATE projects
SET name = @name, description = @description, time_zone = @time_zone, allowed_domains = @allowed_domains
WHERE id = @id;
