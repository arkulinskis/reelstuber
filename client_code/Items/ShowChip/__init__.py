from anvil import *

from ._anvil_designer import ShowChipTemplate
from ... import router, state


class ShowChip(ShowChipTemplate):
    """A link to a show on the Studio page. item = {id, name, projects}."""

    def __init__(self, **properties):
        super().__init__(**properties)
        state.set_attr(self.link, "href", router.href("show", self.item["id"]))
        self.count.text = str(self.item.get("projects") or 0)
