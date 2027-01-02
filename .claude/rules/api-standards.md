---
paths:
  - "backend/**"
---

# API & Communication Standards

## 1. RESTful Design
- **Resources**: Use nouns, not verbs (e.g., `/transactions` instead of `/getTransactions`).
- **HTTP Methods**: 
  - `GET`: Read data.
  - `POST`: Create resource or trigger action.
  - `PATCH`: Partial update.
  - `PUT`: Full replacement.
  - `DELETE`: Remove resource.

## 2. Response Format
A success answer is the shape its contract declares (`@SchemaResponse`, see `effect.md`). Some older endpoints wrap it in `{ data }` or add `success`; new ones follow the contract.

Error responses (`HttpExceptionFilter`):
```json
{
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human readable message",
    "params": { ... },
    "details": { ... }
  },
  "requestId": "...",
  "traceId": "...",
  "timestamp": "ISO-8601",
  "path": "/api/v1/..."
}
```

The OAuth endpoints are the exception: they answer `{ error, error_description }` as the OAuth standard requires (`mcp-oauth/oauth-error.ts`).

## 3. Documentation (OpenAPI)
- The contracts in `packages/contracts` describe request and response shapes.
- In a controller that already uses Swagger decorators (`@ApiOperation`, `@ApiResponse`), document a new or changed endpoint the same way and keep the text current.

## 4. Versioning
- Use URI versioning (e.g., `/api/v1/...`). 
- Do not introduce breaking changes in the same version. Create a new version for breaking changes.
