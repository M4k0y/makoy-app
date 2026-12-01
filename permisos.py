"""Comprobaciones compartidas por las rutas de administración."""
from fastapi import HTTPException, Request


def exigir_admin(req: Request, detalle="Solo Álvaro"):
    if (getattr(req.state, "user", None) or {}).get("role") != "admin":
        raise HTTPException(403, detalle)
