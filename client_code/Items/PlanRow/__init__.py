import datetime
import json

from anvil import *
from anvil.js import window

from ._anvil_designer import PlanRowTemplate
from ... import router, rs, state


class PlanRow(PlanRowTemplate):
    """One reel on the posting plan. item = a reel from RS.db.plan(). A change raises x-save(reel, post) on the panel."""

    def __init__(self, **properties):
        super().__init__(**properties)
        r = self.item
        post = r.get("post") or {}
        at, done = post.get("at") or "", bool(post.get("done"))
        state.set_attr(self.row, "data-reel", r["id"])
        state.set_attr(self.link, "href", router.href("clip", r["project_id"], r["id"]))
        state.set_attr(self.link, "aria-label", "Open %s in the editor" % r["title"])
        late = bool(at) and not done and at < datetime.datetime.now().strftime("%Y-%m-%dT%H:%M")
        self.row.classes["late"] = late
        self.meta.text = ("Time to post! · " if late else "") + " · ".join([b for b in ("%d s" % round(r["seconds"]), r["project"], r.get("show")) if b])
        self.dom_nodes["at"].value = at
        self.dom_nodes["at"].addEventListener("change", self._at)
        self.when_box.visible = not done
        self.done_button.text = "Not posted" if done else "Posted"
        self.done_button.visible = done or bool(at)
        self.clear_button.visible = bool(at) and not done

    @handle("", "show")
    def form_show(self, **event_args):
        self.pic.draw(self.item["style"], {"width": 72, "hook": "", "t": 1.4})

    def _save(self, **changes):
        post = dict(self.item.get("post") or {})
        for k, v in changes.items():
            if v:
                post[k] = v
            else:
                post.pop(k, None)
        self.parent.raise_event("x-save", reel=self.item, post=post)

    def _at(self, event):
        self._save(at=str(self.dom_nodes["at"].value or "")[:16])

    @handle("done_button", "click")
    def done_button_click(self, **event_args):
        self._save(done=not (self.item.get("post") or {}).get("done"))

    @handle("clear_button", "click")
    def clear_button_click(self, **event_args):
        self._save(at=None)

    @handle("copy_button", "click")
    def copy_button_click(self, **event_args):
        r = self.item
        post = r.get("post") or {}
        if not post.get("caption"):   # not written yet: the same text the editor's Post tab would write
            # a reel from a show gets that show's hashtags, never another client's
            kit = rs.RS.kit if r.get("hashtags") is None else rs.js_value({"hashtags": r["hashtags"]})
            clip = {"title": r["title"], "start": r.get("start") or 0, "end": (r.get("start") or 0) + r["seconds"], "style": r["style"]}
            post = json.loads(window.JSON.stringify(rs.RS.postCopy(rs.js_value(clip), rs.js_value(r["words"]), kit, 0)))
        text = "\n\n".join([t for t in (post.get("caption"), post.get("hashtags")) if t])
        try:
            window.navigator.clipboard.writeText(text)
            state.toast("Caption copied. Paste it into the app you post with.", "ok")
        except Exception:
            alert(text, title="Copy your caption", role="app-dialog")
