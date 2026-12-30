"""
Descarga el reporte diario de encuestas de satisfaccion desde Yoizen (Detallado de
Encuestas) y lo envia al dashboard (POST con el archivo) para que quede cargado en
la base.

Variables de entorno esperadas (se configuran como GitHub Secrets del repo):
  YOIZEN_USER             usuario de la plataforma Yoizen (si no esta seteada, se pide por teclado)
  YOIZEN_PASS             contrasena de la plataforma Yoizen (idem, con getpass si no esta seteada)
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
import getpass
import os
import time
from datetime import date, timedelta
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.common.exceptions import ElementClickInterceptedException
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import Select, WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from webdriver_manager.chrome import ChromeDriverManager
import requests

YOIZEN_LOGIN_URL = "https://ultranet.ysocial.net/Login.aspx?Redirect=~/Default.aspx"
YOIZEN_REPORTE_URL = "https://ultranet.ysocial.net/Reports/Surveys.aspx"

DESCARGA_DIR = Path(__file__).parent / "descargas"
DESCARGA_TIMEOUT_SEG = 240  # la generacion del CSV en Yoizen puede tardar segun cuantas encuestas haya en el rango
VENTANA_DIAS = 3  # cuantos dias hacia atras (incluyendo hoy) se piden en cada corrida


def crear_driver() -> webdriver.Chrome:
    DESCARGA_DIR.mkdir(exist_ok=True)
    opciones = Options()
    # YOIZEN_HEADLESS=0 para ver el navegador mientras se prueba localmente.
    if os.environ.get("YOIZEN_HEADLESS", "1") != "0":
        opciones.add_argument("--headless=new")
    opciones.add_argument("--no-sandbox")
    opciones.add_argument("--disable-dev-shm-usage")
    opciones.add_argument("--window-size=1920,1080")
    opciones.add_experimental_option(
        "prefs",
        {
            "download.default_directory": str(DESCARGA_DIR.resolve()),
            "download.prompt_for_download": False,
            "download.directory_upgrade": True,
            "safebrowsing.enabled": True,
        },
    )
    servicio = Service(ChromeDriverManager().install())
    driver = webdriver.Chrome(service=servicio, options=opciones)
    # Las versiones nuevas de Chrome necesitan el comando a nivel "Browser" (no
    # alcanza con "Page") para que la carpeta de descarga se respete de verdad,
    # tanto en headless como con ventana visible.
    driver.execute_cdp_cmd(
        "Browser.setDownloadBehavior",
        {"behavior": "allow", "downloadPath": str(DESCARGA_DIR.resolve())},
    )
    return driver


def obtener_credenciales() -> tuple[str, str]:
    # En GitHub Actions vienen de los Secrets (env vars). Local, si no estan
    # seteadas, se piden por teclado (la contrasena no se muestra en pantalla).
    usuario = os.environ.get("YOIZEN_USER") or input("Usuario Yoizen: ")
    clave = os.environ.get("YOIZEN_PASS") or getpass.getpass("Contraseña Yoizen: ")
    return usuario, clave


def login(driver: webdriver.Chrome) -> None:
    usuario, clave = obtener_credenciales()
    driver.get(YOIZEN_LOGIN_URL)
    espera = WebDriverWait(driver, 20)
    espera.until(EC.presence_of_element_located((By.ID, "ctl00_contentplaceholderContenido_textboxUser")))

    driver.find_element(By.ID, "ctl00_contentplaceholderContenido_textboxUser").send_keys(usuario)
    driver.find_element(By.ID, "ctl00_contentplaceholderContenido_textboxPassword").send_keys(clave)
    driver.find_element(By.ID, "sumbitLogin").click()

    # El boton dispara Login() por JS (no es un submit de formulario comun), asi que
    # esperamos a que la URL deje de ser la de login para confirmar que entro.
    espera.until(lambda d: "Login.aspx" not in d.current_url)


def _click(driver: webdriver.Chrome, elemento) -> None:
    # scrollIntoView + click por JS evita el ElementClickInterceptedException
    # cuando el elemento queda debajo del pie de pagina u otro elemento lo tapa.
    # Se intenta un click nativo primero (igual al de un usuario real, mas fiel
    # a lo que espera el JS de la pagina) y solo se usa el click por JS si el
    # nativo falla por quedar tapado por otro elemento.
    driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", elemento)
    try:
        elemento.click()
    except ElementClickInterceptedException:
        driver.execute_script("arguments[0].click();", elemento)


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

    _click(driver, driver.find_element(By.ID, "ctl00_contentplaceholderContenido_buttonOKFilter"))
    # Tras el postback aparece el boton "Exportar" en la grilla de resultados.
    # element_to_be_clickable (no solo presence) porque el postback puede dejarlo
    # un instante en el DOM pero todavia no visible/habilitado mientras renderiza.
    espera.until(EC.element_to_be_clickable((By.XPATH, "//button[@onclick='Export()']")))


def descargar_reporte(driver: webdriver.Chrome) -> Path:
    # Yoizen siempre nombra el archivo igual ("Detallado de Encuestas.csv"), asi que
    # comparar "antes vs despues" no detecta una descarga que pisa un archivo de una
    # corrida anterior. Se limpia la carpeta antes de cada corrida en vez de diferenciar.
    for f in DESCARGA_DIR.glob("*"):
        f.unlink()

    _click(driver, driver.find_element(By.XPATH, "//button[@onclick='Export()']"))

    # Modal "Exportacion de Encuestas": elegir CSV (value=2, Excel es el default) y confirmar.
    espera = WebDriverWait(driver, 20)
    espera.until(EC.element_to_be_clickable((By.ID, "selectExportFormat")))
    Select(driver.find_element(By.ID, "selectExportFormat")).select_by_value("2")
    time.sleep(1)  # dar tiempo a que el JS de la pagina registre el cambio de formato
    _click(driver, driver.find_element(By.ID, "buttonExportCompleteVisible"))

    esperado = time.time() + DESCARGA_TIMEOUT_SEG
    while time.time() < esperado:
        completos = [f for f in DESCARGA_DIR.glob("*") if not f.name.endswith(".crdownload")]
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
