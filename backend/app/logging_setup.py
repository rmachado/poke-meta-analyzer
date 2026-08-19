"""Console logging for the application's own loggers.

Uvicorn only installs handlers on its ``uvicorn.*`` loggers; the root logger
ends up handler-less, so any ``pma.*`` records would be silently dropped. Give
the ``pma`` logger tree its own stream handler here.
"""
from __future__ import annotations

import logging
import sys


def configure(level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger("pma")
    if not any(isinstance(h, logging.StreamHandler) for h in logger.handlers):
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
        )
        logger.addHandler(handler)
    logger.setLevel(level)
    logger.propagate = False  # we have our own handler; don't double-print
    return logger