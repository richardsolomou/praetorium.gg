## Common problems

### The assistant doesn't list any Praetorium tools

Check that the address is exactly `https://praetorium.gg/mcp` and that it's added as a remote HTTP server, not a local command or SSE. Make sure the connector is switched on for the current chat. Some assistants need a new conversation before new tools appear.

### The assistant answers from memory instead

Start your prompt with "Using Praetorium" or ask it to cite the Praetorium page. An answer with no link didn't come from Praetorium.

### Claude asks before every Praetorium call

Your assistant decides when to ask, not Praetorium. In Claude, open **Customize**, then **Connectors**, choose Praetorium and, on its **Permissions** tab, set the tools you want to **Always allow**. Do it before a voice chat, where answering a prompt for every lookup or simulation stalls the conversation. Praetorium's lookups and simulations only read, so they are safe to allow. Keep the tools that change your rosters or battles on **Always ask**. On a Team or Enterprise plan, your organization's owner may set this for you.

### "This connection request has expired"

Connection requests time out. Go back to your assistant and start the connection again. Do the same for **Could not finish connecting. Start the connection again from your AI assistant.**

### "This app is no longer registered"

Start the connection again from your assistant, which registers it again.

### Signing in keeps sending me back

Finish signing in on the same browser the request opened in, then let it return you to the **Connect to Praetorium** page. If it loops, start the connection again from the assistant. Don't reload the old page.

### It says authorisation is no longer active

You, or something else, revoked the app under **Connected apps**, or the app signed in before a Praetorium update that asks apps to sign in again. Disconnect and reconnect Praetorium in your assistant to sign in again.

### It can see my rosters but can't change them

Check **Connected apps** to see which access you granted. Allow change or management access when the assistant asks for the action you want.

### The simulator refuses a matchup or lists rules as not calculated

The tool refuses unsupported mechanics, illegal unit sizes or attachments, and matchups too large to calculate quickly on the server. Rules it couldn't apply are listed as not calculated.

Open the returned simulator link, or the [simulator](/simulator) directly, where larger matchups run on your own device.

### It can't find a unit or faction

Name the faction in your question, or ask the assistant to list Praetorium's factions first. Names that appear in several factions need narrowing. Units outside the current data won't be found at all.

### Requests start failing after heavy use

The public server allows about 120 requests a minute from one internet address. Wait a minute and try again.

## Limits

- Praetorium doesn't check the assistant's reasoning. Anything it concludes from the data is the assistant's own.
- Rules come as VS Data's summaries, the ones Praetorium's pages show, never the official wording. You'll need the official source for exact text.
- The simulator matches one attacking unit, with up to two attached units, against one defender. You can name a saved loadout or existing damage. Name any detachment rule, enhancement or nearby unit aura that applies.
- An unsaved roster open in your browser stays on that device. To edit it with an assistant, save it first or paste a list into the conversation. Assistants can also read public rosters and watchable battles.
- An assistant's own provider sees what Praetorium returns to it, including your roster and battle details when you've connected your account.
