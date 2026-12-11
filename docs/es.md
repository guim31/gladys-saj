# Inversor solar SAJ

## Presentación

Esta integración lee un **inversor solar SAJ** (Sununo, Suntrio, R5 y otros modelos con un
módulo de comunicación SAJ Ethernet o Wi-Fi) **en su red local**, sin la nube de SAJ
(eSolar), y lleva a Gladys:

- la potencia solar, en vatios;
- la producción de hoy y la producción total, en kWh;
- la potencia máxima de hoy (módulo Ethernet);
- la tensión y la corriente de cada entrada FV;
- la tensión de la red y la temperatura del inversor;
- el estado del inversor (produciendo, en espera, avería…).

Lee las mismas páginas que la integración de Home Assistant (biblioteca `pysaj`): una pequeña
petición HTTP al módulo en cada actualización.

**Desarrollada sin el hardware: sus comentarios son bienvenidos.** La integración se ha
probado con páginas publicadas por propietarios de inversores SAJ, no con un inversor real.
Díganos en el foro de Gladys si funciona con el suyo.

## Requisitos previos

- Un inversor SAJ con un módulo de comunicación **Ethernet** (página `real_time_data.xml`) o
  un módulo **Wi-Fi** cuya página web responda en la red local (página
  `status/status.php`).
- Su dirección IP, visible en su router. Asígnele una dirección fija (reserva DHCP): la
  integración solo encuentra el inversor por esta dirección.
- Para el módulo Wi-Fi: el usuario de su página web, `admin` / `admin` si no se ha
  cambiado.
- Gladys 5.1 o posterior.

## Configuración

1. Instale la integración desde la tienda y abra su pestaña **Configuración**.
2. Introduzca la **dirección IP** del inversor y elija el **módulo de comunicación**:
   Ethernet o Wi-Fi.
3. Solo módulo Wi-Fi: introduzca el **usuario** y la **contraseña** de su página web. Si se
   dejan vacíos, ambos son `admin`.
4. Elija el **intervalo de actualización** (de 15 segundos a 5 minutos, 30 segundos por
   defecto) y el **idioma de los nombres** de las funciones.
5. Guarde. **Hágalo de día**: el inversor se alimenta de los paneles y se apaga por la
   noche. Abra después la pestaña **Descubrimiento** y añada el inversor.

El botón **Probar conexión** lee el inversor en el momento e indica su modelo, su número de
serie, su potencia y su estado, o el motivo por el que no responde.

## El dispositivo

Un dispositivo por inversor, con el nombre de su modelo (`SAJ Sununo Plus 5K-M`),
identificado por su número de serie. Sus funciones, todas de solo lectura:

| Función                  | Unidad | Notas                                     |
| ------------------------ | ------ | ----------------------------------------- |
| Producción solar         | W      | potencia CA entregada por el inversor     |
| Producción de hoy        | kWh    | vuelve a 0 a medianoche                   |
| Producción total         | kWh    | contador desde la puesta en marcha        |
| Potencia máxima de hoy   | W      | solo módulo Ethernet                      |
| Tensión FV1, FV2 (FV3)   | V      | una por entrada FV que indica el inversor |
| Corriente FV1, FV2 (FV3) | A      | por entrada (suma de sus cadenas)         |
| Tensión de la red        | V      | fase 1 en un inversor trifásico           |
| Temperatura del inversor | °C     |                                           |
| Estado del inversor      | texto  | Produciendo, En espera, Avería, Apagado…  |

Una función solo existe si el inversor indica su valor. Una entrada FV a 0 V en un módulo
Wi-Fi (entrada que el modelo no tiene) se omite; aparece, con una **Actualización** propuesta
en la pestaña Descubrimiento, la primera vez que tiene tensión.

## La noche

El inversor se alimenta de los paneles: **al anochecer se apaga y deja de responder**. Es
normal, y la integración muestra entonces:

- una potencia de 0 W, tensiones y corrientes FV a 0;
- el estado «Apagado (noche o sin respuesta)»;
- la producción de hoy sin cambios hasta medianoche, luego 0;
- el estado de conexión de la integración todavía en verde.

El estado solo pasa a rojo si el inversor no ha respondido desde hace **24 horas**, o si
nunca ha respondido desde que se guardó la configuración (de noche, vuelva a guardarla por la
mañana). El dispositivo se conserva en el almacenamiento de la integración: tras un reinicio
de Gladys por la noche, está ahí de inmediato.

## Seguimiento de energía

La producción total es una función `index` de la categoría producción solar: Gladys puede
usarla en el panel de energía. La producción de hoy sigue el contador diario del inversor.

## Widget del panel

El widget **Inversor SAJ** muestra la potencia, la producción de hoy y total, un gráfico de
la potencia de las últimas 24 horas y una lista de estado: estado del inversor, pico de hoy,
cada entrada FV (tensión y corriente), tensión de la red, temperatura y hora de la última
respuesta.

Dos ajustes ocultan el gráfico y la lista de estado. El widget nunca envía una petición al
inversor: muestra la última lectura.

## Desencadenantes de escena

- **Avería del inversor SAJ**: el inversor entra en avería. Se activa con el cambio, como
  máximo una vez cada 10 minutos, nunca por una avería ya presente al iniciar la
  integración. Variable: el estado del inversor, en texto.
- **Fin de la producción SAJ del día**: el inversor se ha apagado por la noche tras
  producir, confirmado por 15 minutos sin respuesta. Una vez al día. Variables: la
  producción de hoy (kWh) y la potencia máxima (W).

Para actuar sobre un umbral de potencia (excedente por encima de 2.000 W durante 10
minutos…), use el desencadenante de dispositivo de Gladys sobre la función Producción solar:
ya tiene el umbral y la duración.

## Acciones de escena

**Leer la producción SAJ** da a la escena las últimas cifras: potencia (W), producción de hoy
(kWh), producción total (kWh), estado (texto) y si el inversor está encendido. No consulta
el inversor: por la noche da una potencia de 0. Solo falla (en rojo en los registros de la
escena) si el inversor nunca se ha leído.

## Ejemplos de escenas

- Al final del día, enviar «Hoy los paneles han producido {{energy_today}} kWh (pico
  {{peak_power}} W)» a su teléfono: desencadenante _Fin de la producción SAJ del día_, luego
  _Enviar un mensaje_.
- Avisar cuando el inversor entra en avería: desencadenante _Avería del inversor SAJ_, luego
  _Enviar un mensaje_ con el estado.
- Poner en marcha el lavavajillas cuando la potencia solar se mantiene por encima de 1.500 W
  durante 10 minutos: desencadenante de dispositivo sobre _Producción solar_.

## Peticiones al inversor

- Módulo Ethernet: `GET /equipment_data.xml` (identidad) al iniciar la integración y cada 6
  horas, `GET /real_time_data.xml` en cada actualización. Sin usuario.
- Módulo Wi-Fi: `GET /info.php` y `GET /status/status.php`, del mismo modo, con
  autenticación HTTP básica.
- Mientras el dispositivo no se haya añadido en Gladys, el inversor se lee cada 10 minutos
  como máximo.
- HTTP simple, solo en su red local: nada sale a internet. La contraseña nunca se escribe en
  los registros.

## Solución de problemas

- **«El inversor no responde»**: por la noche es lo esperado; espere al amanecer. Si no,
  compruebe la dirección (la página web del inversor debe abrirse en un navegador desde su
  red) y que Gladys está en la misma red.
- **«No es la página esperada»**: el tipo de módulo de comunicación es incorrecto. Pruebe el
  otro.
- **«Rechaza el usuario o la contraseña»**: compruebe el usuario de la página web del módulo
  Wi-Fi.
- **Un módulo SAJ reciente que solo habla con la aplicación (Bluetooth, nube eSolar)**: no
  tiene página local, por lo que no es compatible.
- Registros: configure `LOG_LEVEL=debug` para ver cada lectura.

## Límites

- **Desarrollada sin el hardware**: la posición de los campos de la página Wi-Fi procede de
  `pysaj` y de un script publicado por Paessler; la tensión de la red y los valores FV del
  módulo Wi-Fi no se han comprobado en un inversor real.
- Un solo inversor por instalación de la integración.
- Solo lectura: no se envía nada al inversor.
- No se leen la frecuencia de la red, las corrientes de fase ni la batería (modelos híbridos
  H1).
- Un módulo Ethernet que no da número de serie se identifica por su dirección: cambiar de
  dirección crea entonces un nuevo dispositivo.
- Un corte del inversor de más de 15 minutos durante el día (módulo reiniciado) activa el fin
  de producción antes de tiempo.

## Créditos

Basada en [pysaj](https://github.com/fredericvl/pysaj) (MIT) y en la integración `saj` de
Home Assistant (Apache 2.0). Sin relación con SAJ (Guangzhou Sanjing Electric).
