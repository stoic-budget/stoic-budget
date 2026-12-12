# Stoic Budget Frontend

Frontend application of the bank statement processing system, built on Next.js.

## Installation

```bash
npm install
```

`postinstall` and `prebuild` run `intlayer build` — without the intlayer configuration neither install nor build works.

## Environment setup

`.env.local` is generated from the repository root and is not committed:

```bash
npm run setup:env
```

Main variables: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPPORT_EMAIL`. Requests to `/api/*` and `/uploads/*` are proxied to `API_PROXY_TARGET` (`http://127.0.0.1:3001` by default). In the production image the `NEXT_PUBLIC_*` values are fixed at build time.

## Running the application

### Development

```bash
npm run dev
```

The application will be available at: `http://localhost:3000`

### Production

```bash
npm run build   # vite build (vinext), output in dist/standalone
npm run start
```

## Tests and checks

```bash
npm test             # Vitest
npm run lint:check   # Biome
npm run lint:fix     # Biome autofix
npm run lint:css     # stylelint for SCSS
npm run type-check   # TypeScript
```

## Project structure

```
app/
├── (auth)/          # Sign-in, registration, password reset, email confirmation
├── (main)/          # Main sections of the application
├── (onboarding)/    # Onboarding
├── components/      # React components
├── contexts/        # React contexts (auth, workspace)
├── hooks/           # Custom hooks
├── lib/             # API client (axios), CSRF helper, utilities
├── styles/          # Global SCSS
├── layout.tsx       # Root layout
└── page.tsx         # Home page
components/          # Shared components outside app/
lib/                 # Shared utilities outside app/
proxy.ts             # Next.js proxy
```

## Authentication

Tokens are stored in HttpOnly cookies and are not accessible to JavaScript: the axios client sends requests with `withCredentials`, and for mutating requests adds the `x-csrf-token` header from the `csrf_token` cookie (`app/lib/csrf.ts`).
