"""Page addresses: #name/arg1/arg2 -> a page Form (open_form), with sign-in rules. Same addresses as the JavaScript
version, so links people shared keep working (#project/<id>/find, #clip/<pid>/<cid>, #admin/usage ...).

Links in templates are plain <a href="#home">; code calls router.go("project", id).

    PAGES[name] = (who may open it, browser-tab title)   who: None = anyone, "guest" = signed out only, "user", "admin"
    NAV = the main menu (header + phone tab bar, for everyone: guests can use the whole studio): (page, label, icon)
New page: add it to PAGES, to _form() and (if it belongs in the menu) to NAV.
"""
import anvil
import anvil.js
from anvil.js import window

from . import state

PAGES = {
    "landing": (None, "Turn long videos into reels"),
    "auth": ("guest", "Sign in"),
    "home": (None, "Studio"),
    "project": (None, "Project"),
    "clip": (None, "Edit reel"),
    "show": (None, "Show"),
    "plan": (None, "Posting plan"),
    "templates": (None, "Templates"),
    "brand": (None, "Brand kit"),
    "profile": ("user", "Your profile"),
    "admin": ("admin", "Admin"),
}
NAV = [("home", "Studio", "film"), ("plan", "Plan", "calendar"), ("templates", "Templates", "grid"), ("brand", "Brand kit", "palette")]
APP_NAME = "Reelstuber"
_r: dict = {"after": "", "listening": False, "page": None, "turn": 0}


def _form(name):
    """The page's Form class (imported when first needed, so start-up stays quick)."""
    if name == "landing":
        from .Pages.Landing import Landing
        return Landing
    if name == "auth":
        from .Pages.Auth import Auth
        return Auth
    if name == "home":
        from .Pages.Home import Home
        return Home
    if name == "project":
        from .Pages.Project import Project
        return Project
    if name == "clip":
        from .Pages.Clip import Clip
        return Clip
    if name == "show":
        from .Pages.Show import Show
        return Show
    if name == "plan":
        from .Pages.Plan import Plan
        return Plan
    if name == "templates":
        from .Pages.Templates import Templates
        return Templates
    if name == "brand":
        from .Pages.Brand import Brand
        return Brand
    if name == "profile":
        from .Pages.Profile import Profile
        return Profile
    from .Pages.Admin import Admin
    return Admin


def parse(hash_text):
    h = (hash_text or "").lstrip("#").lstrip("!").lstrip("/").split("?")[0]
    parts = [window.decodeURIComponent(p) for p in h.split("/") if p]
    return (parts[0] if parts else ""), parts[1:]


def href(name, *args):
    """'#name/arg1/arg2' with every part URL-encoded (row ids contain brackets and commas)."""
    return "#" + "/".join([name] + [window.encodeURIComponent(str(a)) for a in args if a not in (None, "")])


def home_page():
    return "home" if state.me() else "landing"


def show():
    """Open the page for the current address."""
    name, args = parse(window.location.hash)
    if name not in PAGES:
        name, args = home_page(), []
    who = PAGES[name][0]
    if who == "guest" and state.me():
        name, args = "home", []
        replace("home")
    elif who in ("user", "admin") and not state.me():
        _r["after"] = window.location.hash
        name, args = "auth", []
    elif who == "admin" and not state.is_admin():
        state.toast("That page is for admins only.", "error")
        name, args = "home", []
        replace("home")
    old = _r["page"]
    if old is not None and hasattr(old, "leave"):
        old.leave()  # pages with unsaved edits (the brand kit) finish up here
    window.document.title = PAGES[name][1] + " · " + APP_NAME
    window.UI_READY = False
    _r["turn"] += 1
    turn = _r["turn"]
    page = _form(name)(args=args)
    if turn != _r["turn"]:
        return  # another page was opened while this one was still waiting for the server: that one stays
    _r["page"] = page
    anvil.open_form(page)
    shell = getattr(page, "layout", None)
    if shell is not None and hasattr(shell, "refresh"):
        shell.refresh(name)  # Anvil reuses the layout between pages: tell it who is signed in and which page is open
    window.scrollTo(0, 0)
    if not getattr(page, "waits", False):
        window.UI_READY = True  # tests and screenshots wait for this (pages with waits = True set it once loaded)


def go(name, *args):
    """Go to a page. Same address again = reload the page."""
    target = href(name, *args)
    if window.location.hash == target:
        show()
    else:
        window.location.hash = target


def replace(name, *args):
    """Change the address without opening anything (a page that switches its own view)."""
    window.history.replaceState(None, "", href(name, *args))


def after_sign_in():
    """Where to go once someone signs in: the page they were heading for, or home."""
    target = _r["after"]
    _r["after"] = ""
    if target and target != window.location.hash:
        window.location.hash = target
    else:
        go("home")


def remember_after(target):
    _r["after"] = target


def _on_hash(event):
    show()


def start():
    if not _r["listening"]:
        window.addEventListener("hashchange", anvil.js.report_exceptions(_on_hash))
        _r["listening"] = True
    show()
