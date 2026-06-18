# Stream Viewer

Transmite video y audio desde una capturadora a unas pocas personas usando un túnel [playit.gg](https://playit.gg) (HTTP, sin SSL).

## Requisitos

- Node.js 18+
- Chrome o Edge
- Capturadora USB/HDMI
- Cuenta playit.gg con túnel TCP/HTTP al puerto **3000**

## Instalación

```bash
npm.cmd install
npm.cmd run dev
```

## Uso con playit

### 1. Transmisor (tu PC con la capturadora)

1. Abre **http://localhost:3000**
2. Concede permisos, elige capturadora y audio
3. Pulsa **Iniciar transmisión**
4. En playit, crea un túnel que apunte a `127.0.0.1:3000`
5. Pega la URL de playit en el campo del panel (ej. `http://209.x.x.x:1234`)
6. Copia el enlace `/view` y compártelo

### 2. Espectadores

1. Abren el enlace que compartiste, ej. `http://209.x.x.x:1234/view`
2. Pulsa **Activar audio** si no escuchan nada

## Producción

```bash
npm.cmd run build
npm.cmd start
```

## Notas

- **Tú** siempre transmites desde `localhost:3000` (el navegador exige localhost para la capturadora)
- **Ellos** ven por la URL del túnel playit con `/view`
- Un solo puerto (3000) para web y streaming — ideal para playit
- No requiere certificado SSL
