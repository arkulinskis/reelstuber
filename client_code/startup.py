"""The app starts here (anvil.yaml: startup module). One server call to learn who is signed in (Anvil's loading
spinner shows meanwhile), the Privacy & Terms kit, the bridge to the JavaScript engines, then the page for the address
in the browser bar."""
import anvil.server
from anvil.js import window

from . import legal, router, rs, state
from . import session_guard

session_guard.start()  # an expired server session reloads quietly instead of "Session expired, refresh now"

LEGAL_THEME = {"accent": "#D01F69"}  # colours for the Privacy & Terms page (the text-safe pink, --c-link in app.css)

legal.setup(LEGAL_THEME)
rs.setup()
state.set_me(anvil.server.call("get_me"))
if state.me():
    legal.refresh_soon()
from . import lifetime  # $34 lifetime gate: free until the App Secret stripe_secret_key is set
lifetime.handle_return()
window.RS_GATE = lifetime.gate   # rs-screens.js asks before batch export and the paid caption styles (True while off)
router.start()
