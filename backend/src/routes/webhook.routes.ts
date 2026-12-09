import { Router } from "express";
import { SimulateController } from "../modules/dev/simulate.controller";
import { devOnly } from "../middlewares/dev-only.middleware";

const router = Router();

// Speko's tool and call-event webhooks need the raw body, so they are mounted in app.ts.

// Local simulation endpoint for testing (disabled in production)
router.post("/simulate", devOnly, SimulateController.simulateCallResult);

export default router;
