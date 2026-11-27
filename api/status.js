import { hasKey, modelName } from './_lib.js';

export default function handler(req, res) {
  res.status(200).json({ ai: hasKey(), model: hasKey() ? modelName() : null });
}
