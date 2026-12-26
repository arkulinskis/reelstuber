"""Shows (client folders): one place per show or client for its look, its names list and its reels.

A project can sit in one show or in none; nothing moves by itself, and projects made before there were shows stay
where they are. Everything here is private: every call starts from the signed-in person's own rows, and an id that
belongs to someone else gets the same answer as an id that doesn't exist.

    shows_list()                    [{id, name, projects, ready}]
    show_get(id)                    the show page: show, projects, reels ready to post, exports
    show_create(name)               starts with a copy of the person's brand kit; two are free (FREE_SHOWS)
    show_save(id, fields)           name, kit, words ([{f: "how it gets misheard, or this", r: "how it is written"}])
    show_delete(id)                 the folder goes, its projects and exports stay
    project_show(project_id, id)    put a project in a show (id None: take it out)
"""
import anvil.server
from anvil.tables import app_tables
import anvil.tables as tables

from . import common as C
from . import Brand, Lifetime, Studio, Styles

FREE_SHOWS = 2
MAX_SHOWS = 100
FEATURE = "More than two shows"


def clean_names(words):
    out = []
    for x in (words if isinstance(words, list) else [])[:300]:
        if not isinstance(x, dict):
            continue
        f, r = C.text(x.get("f"), 200), C.text(x.get("r"), 80)
        if f and r:
            out.append({"f": f, "r": r})
    return out


def show_dict(s, full=False):
    d = {"id": s.get_id(), "name": s["name"] or "Show"}
    if full:
        d.update(kit=dict(s["kit"] or {}), words=list(s["words"] or []))
    return d


def _own(show_id):
    me = C.require_user()
    s = C.row_by_id(app_tables.shows, show_id)
    return me, (s if s is not None and s["owner"] == me else None)


@anvil.server.callable(require_user=True)
def shows_list():
    me = C.require_user()
    rows = app_tables.shows.search(tables.order_by("name"), owner=me)
    return C.ok(shows=[dict(show_dict(s), projects=len(app_tables.projects.search(owner=me, show=s))) for s in rows], free=FREE_SHOWS)


@anvil.server.callable(require_user=True)
def show_get(show_id):
    me, s = _own(show_id)
    if s is None:
        return C.fail("That show isn't here any more.")
    projects = list(app_tables.projects.search(tables.order_by("updated", ascending=False), owner=me, show=s))
    ready = []
    for p in projects:
        ready += [{"id": c.get_id(), "project_id": p.get_id(), "project": p["title"] or "", "title": c["title"] or "",
                   "seconds": (c["end"] or 0) - (c["start"] or 0)} for c in app_tables.clips.search(project=p, status="ready")]
    ex = app_tables.exports.search(tables.order_by("created", ascending=False), owner=me, show=s)
    return C.ok(show=show_dict(s, True), projects=[Studio.project_summary(p) for p in projects], ready=ready,
                exports=[export_dict(e) for e in ex[:200]], export_count=len(ex))


def export_dict(e):
    title = e["title"] or (e["clip"]["title"] if e["clip"] else "") or "A deleted reel"
    return {"title": title, "project": (e["project"]["title"] if e["project"] else "") or "", "seconds": e["seconds"] or 0,
            "aspect": e["aspect"] or "", "format": e["format"] or "", "at": C.iso(e["created"]),
            "clip": e["clip"].get_id() if e["clip"] else None, "project_id": e["project"].get_id() if e["project"] else None}


@tables.in_transaction
def _add(me, name, kit, words=None):
    """Counting and adding in one transaction, so two clicks at once can't slip past the limit."""
    n = len(app_tables.shows.search(owner=me))
    if n >= MAX_SHOWS:
        return None, C.fail("You have %d shows. Delete one you no longer use first." % MAX_SHOWS)
    if n >= FREE_SHOWS and not Lifetime.unlocked(me):
        return None, dict(C.fail(Lifetime.LOCKED_MESSAGE), lifetime=FEATURE)
    now = C.now()
    return app_tables.shows.add_row(owner=me, name=name, kit=kit, words=words or [], created=now, updated=now), None


@anvil.server.callable(require_user=True)
def show_create(name):
    me = C.require_user()
    name = C.text(name, 60)
    if len(name) < 2:
        return C.fail("Give the show a name (at least 2 characters).")
    s, err = _add(me, name, Brand.kit_of(me))
    return err or C.ok(show=show_dict(s, True))


@anvil.server.callable(require_user=True)
def show_save(show_id, fields):
    me, s = _own(show_id)
    if s is None:
        return C.fail("That show isn't here any more.")
    if not isinstance(fields, dict):
        return C.fail("Nothing to save.")
    ch = {}
    if "name" in fields:
        ch["name"] = C.text(fields["name"], 60)
        if len(ch["name"]) < 2:
            return C.fail("Give the show a name (at least 2 characters).")
    if "kit" in fields and isinstance(fields["kit"], dict):
        ch["kit"] = Styles.clean_kit(fields["kit"])
    if "words" in fields:
        ch["words"] = clean_names(fields["words"])
    if ch:
        s.update(updated=C.now(), **ch)
    return C.ok(show=show_dict(s, True))


@anvil.server.callable(require_user=True)
def show_delete(show_id):
    me, s = _own(show_id)
    if s is None:
        return C.ok()
    for p in app_tables.projects.search(owner=me, show=s):
        p["show"] = None
    for e in app_tables.exports.search(owner=me, show=s):
        e["show"] = None
    s.delete()
    return C.ok()


@anvil.server.callable(require_user=True)
def project_show(project_id, show_id=None):
    me, p = Studio._own_project(project_id)
    if p is None:
        return C.fail("That project isn't here any more.")
    s = None
    if show_id:
        me, s = _own(show_id)
        if s is None:
            return C.fail("That show isn't here any more.")
    p["show"] = s
    for e in app_tables.exports.search(owner=me, project=p):   # its reels are listed with the show it sits in
        e["show"] = s
    return C.ok(show=show_dict(s, True) if s is not None else None)


def import_shows(me, shows):
    """A guest's shows into the new account, as far as they fit. -> ({local id: row}, names left out)"""
    made, left = {}, []
    for x in (shows if isinstance(shows, list) else [])[:20]:
        if not isinstance(x, dict) or len(C.text(x.get("name"), 60)) < 2:
            continue
        row, err = _add(me, C.text(x["name"], 60), Styles.clean_kit(x.get("kit") if isinstance(x.get("kit"), dict) else {}), clean_names(x.get("words")))
        if err:
            left.append(C.text(x["name"], 60))
        else:
            made[C.text(x.get("id"), 60)] = row
    return made, left
