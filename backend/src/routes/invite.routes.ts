import { Router } from "express";
import { InviteController } from "../modules/invites/invite.controller";

// Public: opened by a friend from a shared link, without an account
const router = Router();

router.get("/:token", InviteController.get);
router.post("/:token/accept", InviteController.accept);
router.post("/:token/decline", InviteController.decline);

export default router;
