# Policy-as-Code (OPA/Rego)

This directory holds the OPA/Rego policies that CI runs with `conftest`.

Running them locally (example):

```bash
# Compose files
docker run --rm -v "$PWD":/project -w /project openpolicyagent/conftest:v0.56.0 \
  test -p infra/policy/docker-compose docker-compose.yml docker-compose.dev.yml

# GitHub Actions workflows
docker run --rm -v "$PWD":/project -w /project openpolicyagent/conftest:v0.56.0 \
  test -p infra/policy/github-actions .github/workflows/*.yml
```

Both checks run in CI and in CD.

