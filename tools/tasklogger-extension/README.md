# BIM Nexus - Tasklogger companies (browser extension)

Lets the Clients page's **Update from Tasklogger** button work with one click. When BIM Nexus opens
Tasklogger in a new tab, this reads the company list with the user's own Tasklogger sign-in, sends it
back to BIM Nexus and closes the tab. It does nothing in any other tab, keeps no password, and sends
only five fields per company (id, Client ID, business name, closed, blacklisted).

Install once (Chrome or Edge):
1. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder (`tools\tasklogger-extension` in the BIM folder).

Without it the button still works: click the Tasklogger bookmark in the tab it opens (see the panel's
"First time?" steps), or choose a saved companies file.
