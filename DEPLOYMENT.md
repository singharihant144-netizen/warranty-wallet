# Deployment and hosting

## Current live application

https://warranty-wallet-arihant.greyadage8.chatgpt.site/

The live app runs on Cloudflare Workers through ChatGPT Sites, with provisioned D1 and R2 resources and platform-managed ChatGPT sign-in. It is currently private to the owner. This GitHub repository stores the complete source; it is not a GitHub Pages deployment.

## Publishing changes

Ask the connected Sites development environment to open the existing project identified in `.openai/hosting.json`, apply changes from this repository, run the build and backend tests, then publish through the supported Sites workflow. The existing project identity must be reused. Source synchronization and publishing require the connected owner account. Do not commit short-lived source credentials.

## Running on another hosting provider

This code depends on the Workers runtime, D1, R2 and a trusted sign-in boundary. Moving it to an independent Cloudflare account requires provisioning the storage bindings and migrations and replacing the host-specific authentication integration with a supported authentication provider. Do not expose the identity-header-based backend directly without such a boundary. Render/Vercel deployment is not configured in this repository.

## Validation

The approved build passed TypeScript checking, production compilation, 16 D1/R2 integration assertions and browser checks for product creation, claim updates and trash/restore. Integration tests create disposable local data only.
