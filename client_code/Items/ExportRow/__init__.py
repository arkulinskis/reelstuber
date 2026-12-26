from anvil import *

from ._anvil_designer import ExportRowTemplate
from ... import router, state


class ExportRow(ExportRowTemplate):
    """One reel in a show's lists: ready to post (no "at") or exported. item = a row of RS.db.showGet()."""

    def __init__(self, **properties):
        super().__init__(**properties)
        r = self.item
        clip = r.get("clip") or r.get("id")
        if clip and r.get("project_id"):
            state.set_attr(self.link, "href", router.href("clip", r["project_id"], clip))
        else:
            state.set_attr(self.link, "href", None)
        bits = [r.get("project") or "", "%d s" % round(r.get("seconds") or 0), r.get("aspect") or "",
                state.short_date(r.get("at")) if r.get("at") else ""]
        self.meta.text = " · ".join([b for b in bits if b])
