"""Límites de las integraciones nativas y ubicaciones de datos."""
import sys
from pathlib import Path

from fastapi import HTTPException, Request

from permisos import exigir_admin


def es_mac():
    return sys.platform == "darwin"


def solo_mac():
    if not es_mac():
        raise HTTPException(501, "Solo en Mac")


def solo_mac_api(request: Request):
    exigir_admin(request)
    solo_mac()


def raiz_datos():
    return Path.home() / "Documents" / "Makoy"


def raiz_cerebro():
    if es_mac():
        return Path.home() / "Library" / "Mobile Documents" / "com~apple~CloudDocs" / "Makoy" / "Cerebro"
    return raiz_datos() / "Cerebro"
