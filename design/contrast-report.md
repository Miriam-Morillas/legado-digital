# Informe de contraste de la marca

Generado por `python3 design/check_contrast.py` a partir de `config/brand.json`.
Cálculo WCAG 2.x con luminancia relativa sRGB. Es una comprobación de color, no una auditoría de accesibilidad completa.

| Primer plano | Fondo | Uso | Ratio | Mínimo | Resultado | Dónde se usa |
| --- | --- | --- | --- | --- | --- | --- |
| azulProfundo `#17324D` | crema `#F7F3EC` | texto | 11.87:1 | 4.5:1 | cumple | Texto principal y títulos sobre el fondo |
| azulProfundo `#17324D` | superficie `#FFFDF9` | texto | 12.92:1 | 4.5:1 | cumple | Texto principal sobre tarjetas |
| textoSecundario `#4A5B6D` | crema `#F7F3EC` | texto | 6.31:1 | 4.5:1 | cumple | Texto secundario sobre el fondo |
| textoSecundario `#4A5B6D` | superficie `#FFFDF9` | texto | 6.87:1 | 4.5:1 | cumple | Texto secundario sobre tarjetas |
| superficie `#FFFDF9` | azul `#2457EB` | texto | 5.68:1 | 4.5:1 | cumple | Texto de botones principales |
| azul `#2457EB` | crema `#F7F3EC` | texto | 5.22:1 | 4.5:1 | cumple | Enlaces sobre el fondo |
| azul `#2457EB` | superficie `#FFFDF9` | texto | 5.68:1 | 4.5:1 | cumple | Enlaces sobre tarjetas |
| terracotaTexto `#A5543B` | crema `#F7F3EC` | texto | 4.83:1 | 4.5:1 | cumple | Etiquetas de acento sobre el fondo |
| terracotaTexto `#A5543B` | superficie `#FFFDF9` | texto | 5.26:1 | 4.5:1 | cumple | Etiquetas de acento sobre tarjetas |
| superficie `#FFFDF9` | azulProfundo `#17324D` | texto | 12.92:1 | 4.5:1 | cumple | Texto claro sobre bloques azul profundo |
| crema `#F7F3EC` | azulProfundo `#17324D` | texto | 11.87:1 | 4.5:1 | cumple | Texto crema sobre bloques azul profundo |
| azul `#2457EB` | crema `#F7F3EC` | grafico | 5.22:1 | 3.0:1 | cumple | Iconos, bordes de foco y controles |
| azulProfundo `#17324D` | crema `#F7F3EC` | grafico | 11.87:1 | 3.0:1 | cumple | Iconos oscuros |
| terracota `#C87960` | superficie `#FFFDF9` | grafico | 3.25:1 | 3.0:1 | cumple | Acento terracota sobre tarjetas (iconos grandes) |
| terracota `#C87960` | crema `#F7F3EC` | decorativo | 2.99:1 | — | informativo | Acento del logotipo sobre el fondo (no usar para texto) |
| borde `#E3DACB` | crema `#F7F3EC` | decorativo | 1.25:1 | — | informativo | Filetes de separación |

Nota: el terracota original `#C87960` no alcanza 4,5:1 como texto sobre el fondo crema. Para texto de acento se usa `terracotaTexto`; `terracota` queda para detalles gráficos y el logotipo.
