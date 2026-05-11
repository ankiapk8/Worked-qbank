import { Router, type IRouter } from "express";

const router: IRouter = Router();

router.get("/subscription/status", (_req, res) => {
  res.json({ isPro: true, subscription: null });
});

router.get("/subscription/products", (_req, res) => {
  res.json({ data: [] });
});

export default router;
