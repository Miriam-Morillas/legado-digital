# Imagen del backend para el arranque con Docker Compose (SPEC T-07). Solo desarrollo y demo.
# Instala exactamente lo de requirements.lock, comprobando el SHA-256 de cada paquete.
FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

RUN useradd --create-home --uid 10001 legado
WORKDIR /app

COPY requirements.lock .
RUN python -m pip install --require-hashes --only-binary :all: -r requirements.lock

# El código pertenece a root: el usuario del servicio no puede modificarlo.
COPY . .

# Carpetas de datos: cada una es un volumen distinto en compose.yaml (el llavero, aparte de los documentos).
# /app/var guarda la contraseña generada por seed_demo (var/cuentas-demo.txt).
RUN mkdir -p /datos/documentos /datos/llavero /datos/correo /app/var \
    && chown legado:legado /datos/documentos /datos/llavero /datos/correo /app/var \
    && chmod 700 /datos/llavero

USER legado
EXPOSE 8000
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000", "--noreload"]
