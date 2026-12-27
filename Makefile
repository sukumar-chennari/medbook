COMPOSE = docker compose -f infra/docker-compose.yml --env-file .env
LIVE = docker compose -f infra/docker-compose.prod.yml --env-file .env.live

.PHONY: help up down restart logs ps seed nightly test lint reset check-env \
	live live-seed live-logs live-down

help: ## Show the available commands
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-10s %s\n", $$1, $$2}'

check-env:
	@test -f .env || (echo "Missing .env file. Run:  cp .env.example .env" && exit 1)

up: check-env ## Build and start everything, wait until healthy
	$(COMPOSE) up -d --build --wait
	@echo ""
	@echo "Web:           http://localhost:5173"
	@echo "API health:    http://localhost:4000/health"
	@echo "Mailbox:       http://localhost:8025"
	@echo "Mongo browser: http://localhost:8081"

down: check-env ## Stop everything (data is kept)
	$(COMPOSE) down

restart: check-env ## Restart api and worker so they load your code changes
	$(COMPOSE) restart api worker

logs: check-env ## Follow logs from all services
	$(COMPOSE) logs -f --tail=100

ps: check-env ## Show service status and health
	$(COMPOSE) ps

seed: check-env ## Load synthetic data into MongoDB
	$(COMPOSE) exec api npm run seed

nightly: check-env ## Do the nightly jobs right now and show what they changed
	$(COMPOSE) exec worker npm run nightly

test: check-env ## Run API tests inside a container
	@# Two test files at a time. Jest would take one per CPU core, too much for a laptop with 8 GB.
	$(COMPOSE) run --rm --no-deps api npm test -- --maxWorkers=2

lint: ## Lint all code (needs Node on your machine)
	npm run lint

reset: check-env ## Stop everything AND delete all data volumes
	$(COMPOSE) down -v

live: ## Start or update the live setup (release versions, HTTPS, two API copies)
	@infra/live.sh

live-seed: ## Fill the PRACTICE live setup with made-up people (never the real one)
	@grep -q '^DOMAIN=.*\.localhost$$' .env.live || { echo "Only for a practice address (*.localhost)."; exit 1; }
	$(LIVE) run --rm --no-deps -T -e NODE_ENV=development api-1 node dist/scripts/seed.js

live-logs: ## Follow the logs of the live setup
	$(LIVE) logs -f --tail=50

live-down: ## Stop the live setup (data is kept)
	$(LIVE) down
