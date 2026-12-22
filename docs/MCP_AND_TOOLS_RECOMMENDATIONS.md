# MeroKitab — Model Context Protocol (MCP) & Tools Recommendations

## 1. Overview of MCP Integration

The **Model Context Protocol (MCP)** establishes an open, standardized protocol enabling AI development agents (like opencode, Claude, and internal autonomous bots) to inspect, query, and mutate MeroKitab systems safely with structured tool schemas.

Implementing dedicated MCP servers accelerates engineering velocity, database observability, automated testing, and customer support triage.

---

## 2. Recommended MCP Servers for MeroKitab

### 1. Supabase MCP Server (`@modelcontextprotocol/server-supabase`)
- **Capabilities:**
  - Execute read-only diagnostic SQL queries against staging and production replicas.
  - Inspect schema definitions, table indices, and RLS policies.
  - Monitor connection pool saturation and query execution plans (`EXPLAIN ANALYZE`).
- **Configuration:**
  ```json
  {
    "mcpServers": {
      "supabase": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-supabase"],
        "env": {
          "SUPABASE_URL": "https://<project-ref>.supabase.co",
          "SUPABASE_SERVICE_ROLE_KEY": "<service-role-key>"
        }
      }
    }
  }
  ```

### 2. Expo / EAS MCP Server (`@modelcontextprotocol/server-expo`)
- **Capabilities:**
  - Trigger and monitor cloud OTA update rollouts (`eas update`).
  - Inspect native build logs (`eas build -p android --profile production`).
  - Audit app credential status (keystores, provisioning profiles, push certificates).

### 3. Sentry MCP Server (`@modelcontextprotocol/server-sentry`)
- **Capabilities:**
  - Retrieve real-time mobile crash stack traces grouped by Android OS version and device manufacturer.
  - Track JavaScript unhandled promise rejections and UI freeze events.
  - Cross-reference crashes with recent EAS update commits.

### 4. Nepali Geocoding & Municipality MCP Server (Custom Internal)
- **Capabilities:**
  - Validate Ward numbers, municipalities, and districts across Nepal's 7 provinces.
  - Estimate road delivery distance between buyer and seller coordinates.
