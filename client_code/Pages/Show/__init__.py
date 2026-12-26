import json

from anvil import *

from ._anvil_designer import ShowTemplate
from ... import router, rs, state


class Show(ShowTemplate):
    """#show/<id>, one show or client (Operate; private to its owner, guests keep two in this browser): its look (the brand
    kit page with this id), the names list its captions use, the reels ready to post, its videos and what was exported."""

    def __init__(self, args=(), **properties):
        super().__init__(**properties)
        self.sid = args[0] if args else ""
        self.show: dict = {}
        self.exports: list = []
        self.names_panel.add_event_handler("x-remove", self._remove)
        self.changes_part.visible = False
        state.live(self.fixed_label)
        self.load()

    def load(self):
        try:
            r = rs.db("showGet", self.sid)
        except Exception as e:
            self.full_part.visible = False
            self.gone_part.visible = True
            self.gone_text.text = rs.message(e)
            return
        self.gone_part.visible = False
        self.show = r["show"]
        self.exports = r["exports"]
        self.name_box.text = self.show["name"]
        state.set_control_attr(self.name_box, "aria-label", "Name of the show")
        state.set_attr(self.kit_link, "href", router.href("brand", self.sid))
        self.look.draw(rs.full_style(self.show.get("kit") or {}), {"width": 150, "t": 1.4, "hook": ""})
        self.draw_names()
        for panel, part, rows in ((self.ready_panel, self.ready_part, r["ready"]), (self.exports_panel, self.exports_part, r["exports"][:50]),
                                  (self.projects_panel, self.projects_part, r["projects"])):
            panel.items = rows
            part.visible = bool(rows)
        self.no_projects.visible = not r["projects"]
        n = r["export_count"]
        self.exports_count.text = "%s, the newest 50 shown" % state.plural(n, "reel") if n > 50 else state.plural(n, "reel")

    def draw_names(self):
        words = self.show.get("words") or []
        self.names_panel.items = words
        self.fix_button.visible = bool(words)

    def _save(self, **fields):
        try:
            self.show = rs.db("showSave", self.sid, fields)
            return True
        except Exception as e:
            state.toast(rs.message(e), "error")
            return False

    def save_name(self, **event_args):
        name = (self.name_box.text or "").strip()
        if name == self.show.get("name"):
            return
        if self._save(name=name):
            state.toast("Renamed", "ok")
        self.name_box.text = self.show["name"]

    @handle("name_box", "pressed_enter")
    def name_box_pressed_enter(self, **event_args):
        self.save_name()

    @handle("name_box", "lost_focus")
    def name_box_lost_focus(self, **event_args):
        self.save_name()

    # ---- the names list
    @handle("heard_box", "pressed_enter")
    def heard_box_pressed_enter(self, **event_args):
        self.written_box.focus()

    @handle("written_box", "pressed_enter")
    def written_box_pressed_enter(self, **event_args):
        self.add_button_click()

    @handle("add_button", "click")
    def add_button_click(self, **event_args):
        heard, written = (self.heard_box.text or "").strip(), (self.written_box.text or "").strip()
        if not heard or not written:
            state.toast("Fill in both: what it hears and what to write.", "error")
            return
        words = [w for w in self.show.get("words") or [] if w["f"].lower() != heard.lower()]
        if self._save(words=[{"f": heard, "r": written}] + words):
            self.heard_box.text = self.written_box.text = ""
            self.draw_names()
            self.heard_box.focus()

    def _remove(self, item, **event_args):
        if self._save(words=[w for w in self.show.get("words") or [] if w != item]):
            self.draw_names()
            self.heard_box.focus()

    @handle("fix_button", "click")
    def fix_button_click(self, **event_args):
        self.fix_button.enabled = False
        try:
            r = json.loads(rs.RS.json.fixShow(self.sid, self.show["name"]))
            self.changes_part.visible = bool(r["places"])
            if r["places"]:
                self.fixed_label.text = "Changed %s in %s." % (state.plural(r["places"], "place"), state.plural(r["videos"], "video"))
                lines = ["%s %s: %s → %s" % (c["video"], c["t"], c["from"], c["to"]) for c in r["changes"][:60]]
                self.changes_label.text = "\n".join(lines + (["and more"] if r["places"] > 60 else []))
            else:
                state.toast("Nothing to change: every name is written right already.")
        except Exception as e:
            state.toast(rs.message(e), "error")
        self.fix_button.enabled = True

    @handle("undo_button", "click")
    def undo_button_click(self, **event_args):
        try:
            rs.RS.undoShow()
            self.changes_part.visible = False
            state.toast("Back to how it was", "ok")
        except Exception as e:
            state.toast(rs.message(e), "error")

    # ---- exports and the folder itself
    @handle("csv_button", "click")
    def csv_button_click(self, **event_args):
        rows = [["Reel", "Video", "Seconds", "Shape", "File", "Exported"]] + [
            [e["title"], e["project"], e["seconds"], e["aspect"], e["format"], (e.get("at") or "")[:10]] for e in self.exports]
        rs.RS.json.csv(self.show["name"], json.dumps(rows))

    @handle("delete_button", "click")
    def delete_button_click(self, **event_args):
        if confirm("Its look and names list are deleted. The videos and reels in it stay in your Studio.", title="Delete %s?" % self.show["name"],
                   buttons=[("Cancel", False), ("Delete", True)], role="app-dialog"):
            try:
                rs.db("showDelete", self.sid)
                state.toast("Show deleted. Its videos are still in your Studio.", "ok")
                router.go("home")
            except Exception as e:
                state.toast(rs.message(e), "error")
