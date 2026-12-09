import { Request, Response } from "express";
import { InviteService } from "./invite.service";

const fail = (res: Response, error: any) => {
  const status = error?.code === "INVALID_INPUT" ? 400 : /not found/i.test(error?.message || "") ? 404 : 500;
  res.status(status).json({ success: false, message: status === 500 ? "Something went wrong." : error.message });
};

/** Public invite endpoints: the friend has no account, the unguessable token is the only key */
export class InviteController {
  /** GET /api/invites/:token */
  public static async get(req: Request, res: Response): Promise<void> {
    try {
      const invite = await InviteService.getInvite(req.params.token);
      if (!invite) {
        res.status(404).json({ success: false, message: "This invite link isn't valid." });
        return;
      }
      res.json({ success: true, data: invite });
    } catch (error) {
      fail(res, error);
    }
  }

  /** POST /api/invites/:token/accept */
  public static async accept(req: Request, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await InviteService.accept(req.params.token) });
    } catch (error) {
      fail(res, error);
    }
  }

  /** POST /api/invites/:token/decline  body: { block?: boolean } */
  public static async decline(req: Request, res: Response): Promise<void> {
    try {
      res.json({ success: true, data: await InviteService.decline(req.params.token, req.body?.block === true) });
    } catch (error) {
      fail(res, error);
    }
  }
}
