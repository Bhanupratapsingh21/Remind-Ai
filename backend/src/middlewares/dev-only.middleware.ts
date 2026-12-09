import { NextFunction, Request, Response } from "express";
import { ENV } from "../config/env";

/**
 * Development-only routes (call outcome simulator)
 */
export const devOnly = (req: Request, res: Response, next: NextFunction): void => {
  if (ENV.NODE_ENV === "production") {
    res.status(404).json({ success: false, message: `Endpoint ${req.method} ${req.url} not found` });
    return;
  }
  next();
};
