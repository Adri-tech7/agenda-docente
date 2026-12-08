# Agenda docente

Agenda para el iPad y la PIM: «Mi día», la semana, y el documento de organización semanal cargado automáticamente.

- **App:** https://adri-tech7.github.io/agenda-docente/
- **Datos:** se guardan en el propio dispositivo y en el Drive personal (archivo `agenda-docente-datos.json`). Las notas de reuniones con familias se quedan solo en el dispositivo.
- **Documento semanal:** se lee con permiso de solo lectura; la app nunca lo modifica.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | La página de la app |
| `styles.css` | El aspecto |
| `logic.js` | Horario, lector del documento, reparto en las horas y posponer |
| `app.js` | Pantallas, Google Drive y Google Docs |
| `sw.js` | Hace que la app funcione sin conexión |
| `manifest.webmanifest` e `icons/` | Para instalarla en la pantalla de inicio |

## Cómo marcar las cosas en el documento

- Cada día, cada área empieza con su etiqueta: **MAT:**, **LCL:** o **CONO:** (también vale añadir texto detrás, como `CONO: EXAMEN`).
- Lo que trabaja el grupo de adaptación va en una línea que empiece por **Adaptación:** dentro del área. Sin nombres.
- La primera fila puede decir «Semana del 11 al 15 de enero»: la app la usa para saber la semana.
