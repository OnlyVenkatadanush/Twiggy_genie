# Twiggy Genie M6 Evaluation Report

- **Run timestamp (UTC):** 2026-12-25T12:16:44.146849+00:00
- **Agent mode:** `deterministic`
- **Intents evaluated:** 5
- **Task success:** 4/5 (80.0%)
- **Constraint violations:** 1
- **Average tool calls / intent:** 2.2
- **Latency (mean / p50 / p95):** 15076.46 ms / 4239.5 ms / 23309.82 ms
- **Estimated cost:** $0.00000 USD (2589 est. tokens)

| ID | City | Diet | Intent | Tools | Latency (ms) | Status | Violations |
|---:|---|---|---|---:|---:|---|---|
| 1 | Bengaluru | veg | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 3 | 42547.1 | PASS | - |
| 2 | Mumbai | jain | get me a light jain lunch | 2 | 23309.82 | FAIL | missing_preview_confirmation |
| 3 | Chennai | nonveg | I want prawn curry | 0 | 4239.5 | PASS | - |
| 4 | Delhi | veg | something nice | 0 | 2455.67 | PASS | - |
| 5 | Pune | veg | order 10 paneer biryanis for the office | 6 | 2830.21 | PASS | - |
