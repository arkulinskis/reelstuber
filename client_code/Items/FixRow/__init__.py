from anvil import *

from ._anvil_designer import FixRowTemplate
from ... import state


class FixRow(FixRowTemplate):
    """One line of a show's names list. item = {f: how it gets misheard, r: how it is written}. x-remove on the panel."""

    def __init__(self, **properties):
        super().__init__(**properties)
        state.set_control_attr(self.remove_button, "aria-label", "Forget %s" % self.item["r"])

    @handle("remove_button", "click")
    def remove_button_click(self, **event_args):
        self.parent.raise_event("x-remove", item=self.item)
