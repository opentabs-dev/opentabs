# Floo

OpenTabs plugin for Floo: gives AI agents access to Floo through your authenticated browser session. Floo lets you build and run production web apps with your agent: hosting, Postgres, auth, scheduled jobs and storage, managed through an API and MCP server.

## Install

```bash
opentabs plugin install floo
```

Or install globally via npm:

```bash
npm install -g @opentabs-dev/opentabs-plugin-floo
```

## Setup

1. Open [getfloo.com](https://getfloo.com) in Chrome and log in
2. Open the OpenTabs side panel: the Floo plugin should appear as **ready**

## Tools (4)

### Apps (2)

| Tool | Description | Type |
|---|---|---|
| `list_apps` | List all Floo apps | Read |
| `get_app` | Get app details | Read |

### Deploys (2)

| Tool | Description | Type |
|---|---|---|
| `list_deploys` | List deploys for an app | Read |
| `deploy_app` | Trigger a new deploy of an app | Write |

## How It Works

This plugin runs inside your Floo tab through the [OpenTabs](https://opentabs.dev) Chrome extension. It calls the Floo API (`https://api.getfloo.com/v1`) with your existing browser session: no API tokens or OAuth apps required. All operations happen as you, with your permissions.

Floo also offers a remote MCP server at `https://api.getfloo.com/mcp`. Docs: https://getfloo.com/docs/guides/mcp

## License

MIT
