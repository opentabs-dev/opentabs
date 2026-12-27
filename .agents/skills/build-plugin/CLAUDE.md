# Maintaining the build-plugin skill

Keep `SKILL.md` short. Its frontmatter identifies plugin authoring tasks and its section guide routes the agent to the relevant parts of [the workflow](./__SKILL__.md). Resolve resources relative to the installed skill directory.

Keep the Codex and Claude Code copies in sync when editing the repository. Validate each entry point and check that the workflow ships with the installed skill. Place runtime usage guidance in the CLI’s `opentabs skill show` output. Report reusable findings to the user and edit installed instructions only on request.
