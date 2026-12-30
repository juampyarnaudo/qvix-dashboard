"""
Descarga el reporte diario de encuestas de satisfaccion desde Yoizen (Detallado de
Encuestas) y lo envia al dashboard (POST con el archivo) para que quede cargado en
la base.

Variables de entorno esperadas (se configuran como GitHub Secrets del repo):
  YOIZEN_USER             usuario de la plataforma Yoizen
  YOIZEN_PASS             contrasena de la plataforma Yoizen
  DASHBOARD_IMPORT_URL    URL del endpoint que recibe el archivo (ej:
                          https://<tu-dominio>/api/encuestas/importar)
  DASHBOARD_IMPORT_TOKEN  token compartido para autenticar el POST

Nota sobre el rango de fechas: en vez de pedir solo "ayer", se pide una ventana de
VENTANA_DIAS hacia atras (incluye hoy) y el endpoint hace upsert por "Codigo del
Caso". Esto evita perder encuestas por el desfasaje de huso horario (el servidor de
Yoizen esta en Etc/UTC +00:00, Argentina es UTC-3) y por casos que quedan
"Iniciada"/"Enviada" el dia que se piden y se completan recien al dia siguiente.

TODO antes de activar el workflow:
  - Verificar en una corrida de prueba que el rango de fechas tipeado (horario
    Argentina) trae los casos esperados, dado el aviso de huso horario del
    servidor mencionado arriba.
"""
import os
import time
from datetime import date, timedelta
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager
import requests

YOIZEN_LOGIN_URL = "https://ultranet.ysocial.net/Login.aspx?Redirect=~/Default.aspx"
YOIZEN_REPORTE_URL = "https://ultranet.ysocial.net/Reports/Surveys.aspx"

DESCARGA_DIR = Path(__file__).parent / "descargas"
DESCARGA_TIMEOUT_SEG = 60
VENTANA_DIAS = 3  # cuantos dias hacia atras (incluyendo hoy) se piden en cada corrida


def crear_driver() -> webdriver.Chrome:
    DESCARGA_DIR.mkdir(exist_ok=True)
    opciones = Options()
    opciones.add_argument("--headless=new")
    opciones.add_argument("--no-sandbox")
    opciones.add_argument("--disable-dev-shm-usage")
    opciones.add_experimental_option(
        "prefs",
        {
            "download.default_directory": str(DESCARGA_DIR.resolve()),
            "download.prompt_for_download": False,
            "safebrowsing.enabled": True,
        },
    )
    servicio = Service(ChromeDriverManager().install())
    driver = webdriver.Chrome(service=servicio, options=opciones)
    # En headless, Chrome necesita este comando CDP para permitir descargas
    # (los prefs de arriba no siempre alcanzan sin el).
    driver.execute_cdp_cmd(
        "Page.setDownloadBehavior",
        {"behavior": "allow", "downloadPath": str(DESCARGA_DIR.resolve())},
    )
    return driver


def login(driver: webdriver.Chrome) -> None:
    driver.get(YOIZEN_LOGIN_URL)
    espera = WebDriverWait(driver, 20)
    espera.until(EC.presence_of_element_located((By.ID, "ctl00_contentplaceholderContenido_textboxUser")))

    driver.find_element(By.ID, "ctl00_contentplaceholderContenido_textboxUser").send_keys(os.environ["YOIZEN_USER"])
    driver.find_element(By.ID, "ctl00_contentplaceholderContenido_textboxPassword").send_keys(os.environ["YOIZEN_PASS"])
    driver.find_element(By.ID, "sumbitLogin").click()

    # El boton dispara Login() por JS (no es un submit de formulario comun), asi que
    # esperamos a que la URL deje de ser la de login para confirmar que entro.
    espera.until(lambda d: "Login.aspx" not in d.current_url)


def _setear_fecha(driver: webdriver.Chrome, element_id: str, fecha: date) -> None:
    campo = driver.find_element(By.ID, element_id)
    # Se asigna el value por JS en vez de send_keys porque el campo tiene un
    # datepicker de jQuery UI enganchado (class "hasDatepicker") que puede abrir
    # un calendario encima y tapar al resto de los elementos de la pagina.
    driver.execute_script("arguments[0].value = arguments[1];", campo, fecha.strftime("%d/%m/%Y"))
    driver.execute_script("arguments[0].blur();", campo)


def aplicar_filtro_fechas(driver: webdriver.Chrome) -> None:
    driver.get(YOIZEN_REPORTE_URL)
    espera = WebDriverWait(driver, 20)
    espera.until(EC.presence_of_element_located((By.ID, "textboxCaseStartFromDate")))

    hoy = date.today()
    desde = hoy - timedelta(days=VENTANA_DIAS - 1)
    _setear_fecha(driver, "textboxCaseStartFromDate", desde)
    _setear_fecha(driver, "textboxCaseStartToDate", hoy)

    driver.find_element(By.ID, "ctl00_contentplaceholderContenido_buttonOKFilter").click()
    # Tras el postback aparece el boton "Exportar" en la grilla de resultados.
    espera.until(EC.presence_of_element_located((By.XPATH, "//button[@onclick='Export()']")))


def descargar_reporte(driver: webdriver.Chrome) -> Path:
    archivos_antes = set(DESCARGA_DIR.glob("*"))
    driver.find_element(By.XPATH, "//button[@onclick='Export()']").click()

    esperado = time.time() + DESCARGA_TIMEOUT_SEG
    while time.time() < esperado:
        nuevos = set(DESCARGA_DIR.glob("*")) - archivos_antes
        completos = [f for f in nuevos if not f.name.endswith(".crdownload")]
        if completos:
            return completos[0]
        time.sleep(2)
    raise TimeoutError("No se detecto la descarga del reporte dentro del tiempo esperado")


def enviar_al_dashboard(archivo: Path) -> None:
    url = os.environ["DASHBOARD_IMPORT_URL"]
    token = os.environ["DASHBOARD_IMPORT_TOKEN"]
    with archivo.open("rb") as f:
        resp = requests.post(
            url,
            headers={"Authorization": f"Bearer {token}"},
            files={"archivo": (archivo.name, f)},
            timeout=30,
        )
    resp.raise_for_status()
    print(f"Reporte enviado correctamente: {archivo.name} -> {resp.status_code}")


def main() -> None:
    driver = crear_driver()
    try:
        login(driver)
        aplicar_filtro_fechas(driver)
        archivo = descargar_reporte(driver)
        enviar_al_dashboard(archivo)
    finally:
        driver.quit()


if __name__ == "__main__":
    main()
