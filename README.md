# PrecioVE para iPhone (sin App Store)

Web app instalable (PWA): conversión Bs ↔ USD ↔ EUR, modo escribir, cámara con OCR y dictado.

## Qué es el “emulador” del Mac (para cuando quieran app nativa)

En Mac, **Xcode** incluye el **Simulador de iPhone**: una ventana que se ve como un teléfono. Sirve para probar apps de iOS en la computadora **sin** un iPhone físico. No es un teléfono real: no tiene cámara física igual ni App Store completa. Para publicar en App Store hace falta cuenta de desarrollador Apple y, normalmente, un Mac con Xcode.

**Esta PWA no necesita Mac.** Se abre en Safari del iPhone.

## Cómo instalar en el iPhone

1. Abrir el enlace **HTTPS** de PrecioVE en **Safari** (no Chrome).
2. Tocar el botón **Compartir** (cuadrado con flecha).
3. Elegir **Añadir a pantalla de inicio**.
4. Confirmar. Queda el ícono como una app.

La cámara solo funciona con **HTTPS** (o localhost).

## Probar en esta PC

```bash
cd PrecioVE-web
npx --yes serve -l 4173
```

Abrir `http://localhost:4173`. Para probar cámara en el teléfono, hay que publicar en HTTPS (GitHub Pages, Netlify, etc.).

## Tasas

Usa `https://ve.dolarapi.com` (oficial USD/EUR) y guarda la última tasa en el teléfono para uso offline.
