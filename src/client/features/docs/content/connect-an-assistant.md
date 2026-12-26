Ask ChatGPT, Claude or Gemini about units, points and missions, with answers from Praetorium's own data. You don't need a Praetorium account.

## Turn it on in your assistant

### ChatGPT

Open [Praetorium in ChatGPT's plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6adb29330cd08191b5833c45b0fffc79) and choose **Install plugin**.

### Claude

Open [Praetorium in Claude's connector directory](https://claude.ai/directory/praetorium) and connect it.

### Gemini

1. In the Gemini web app, open **Settings**, then **Connected Apps**.
2. Under **Custom apps**, add `https://praetorium.gg/mcp`.

Google offers this only to adults in the US with a personal account and Keep Activity on.

### Other assistants

In its settings, look for connectors or MCP servers and add `https://praetorium.gg/mcp`. It uses Streamable HTTP and needs no API key.

In Claude Code:

```text
claude mcp add --transport http praetorium https://praetorium.gg/mcp
```

## Ask your first question

Name Praetorium, so it doesn't answer from memory:

> Using Praetorium, how many points is a five-model Immortals unit for Necrons?

The answer should link to the page it came from. Check that page before you rely on it.

## Using your rosters and battles

The assistant asks before it uses your account. Check the address on the page, then choose **Allow access**.

![The Connect to Praetorium page, where Claude asks to read and edit rosters and battles, the address allowing sends you on to, and Allow access and Cancel.](screenshot:assistant-consent 'Cancel if you did not start this')

See [what it can do](/docs/assistant-account) with each permission.
