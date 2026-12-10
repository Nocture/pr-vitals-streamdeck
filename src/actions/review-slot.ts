import { action } from "@elgato/streamdeck";
import type { PrStatus } from "../pr-status";
import { SLOT_ACTION_UUIDS } from "../profiles";
import { SlotAction } from "./slot-action";

@action({ UUID: SLOT_ACTION_UUIDS.review })
export class ReviewSlotAction extends SlotAction {
  protected readonly list = "review";

  constructor(status: PrStatus) {
    super(status);
    status.addReviewView(this);
  }
}
