<div align="center">

# 3DPython

**Чат-бот для генерации самодостаточных Python-скриптов 3D-моделей в Blender**

[![Blender](https://img.shields.io/badge/Blender-3.6%20LTS%20%7C%204.x%20%7C%205.0%2B-EA7600?style=for-the-badge&logo=blender&logoColor=white)](https://www.blender.org/)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-0F172A?style=for-the-badge&logo=tailwind-css&logoColor=38BDF8)](https://tailwindcss.com/)
[![Boosty](https://img.shields.io/badge/Boosty-Поддержать_автора-F15F2C?style=for-the-badge&logo=boosty&logoColor=white)](https://boosty.to/yadmankoh)

Опишите 3D-сцену, механизм или промышленный объект простым текстом — приложение в потоковом режиме создаст готовый к запуску `.py`-скрипт с процедурной геометрией `bmesh`, PBR-материалами, студийным светом, камерой и анимацией.

</div>

---

## Галерея референсов


<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/ref-1.png" alt="Референс 1" width="100%" />
      <br />
      <sub><b>Референс 1</b> — Гироскутер</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/ref-2.png" alt="Референс 2" width="100%" />
      <br />
      <sub><b>Референс 2</b> — Турбина</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/ref-3.png" alt="Референс 3" width="100%" />
      <br />
      <sub><b>Референс 3</b> — Купол для дрона</sub>
    </td>
  </tr>
</table>

---

## Возможности

| Модуль | Что делает |
| :--- | :--- |
| **Многоходовой чат-конструктор** | Позволяет с нуля описать модель, а затем уточнять детали, менять материалы, габариты и анимацию в одном диалоге. |
| **Загрузка фото и референсов** | Поддерживает отправку изображений (кнопкой, перетаскиванием или через `Ctrl+V`) для воссоздания 3D-модели по фото, чертежу или эскизу. |
| **Потоковый редактор `.PY`** | Извлекает Python-код прямо во время генерации, показывает число строк и позволяет быстро переключаться между версиями из истории. |
| **Надёжный `bmesh` & Data API** | Скрипты строятся через `bmesh` и `bpy.data` без хрупких вызовов `bpy.ops.mesh.primitive_*` или `shade_smooth()`, падающих вне контекста 3D Viewport. |
| **Совместимость с Blender 3.6–5.0+** | Автоматически учитывает изменения в `Principled BSDF` (`Coat Weight` / `Clearcoat`), `Slotted Actions` (Blender 4.4+/5.0) и движках рендера (`CYCLES` / `BLENDER_EEVEE_NEXT` / `BLENDER_EEVEE`). |
| **Готовая студийная сцена** | Каждая генерация раскладывает объекты по коллекциям (`01_Base`, `02_Details`, `03_Studio`), ставит 3-точечный свет, камеру `Presentation_Camera` и 180-кадровую цикличную анимацию. |
| **Экспорт в один клик** | Копирование в буфер обмена или сохранение готового `.py`-файла с автоматическим транслитерированным именем из вашего запроса. |

---

## Архитектура проекта

```text
blender-python-chatbot/
├── assets/                          # Ваши референсы и рендеры для README (ref-1..3.png)
├── server.ts                        # Express + Vite сервер и SSE API (/api/blender-chat)
├── index.html                       # Точка входа HTML и подключение шрифтов
├── package.json                     # Зависимости и npm-скрипты
├── tsconfig.json                    # Конфигурация TypeScript
├── vite.config.ts                   # Конфигурация сборщика Vite + Tailwind CSS v4
├── .env.example                     # Шаблон переменных окружения
└── src/
    ├── main.tsx                     # Монтирование React-приложения
    ├── App.tsx                      # Каркас интерфейса и шапка приложения
    ├── index.css                    # Базовые стили и типографика
    └── components/
        └── BlenderChatBot.tsx       # Двухпанельный чат-бот и панель кода .PY
```

---

## Быстрый старт

### 1. Требования

- **Node.js** версии `20+` — [скачать с официального сайта](https://nodejs.org/en/download)
- **Blender** версии `3.6 LTS`, `4.x` или `5.0+` (для запуска сгенерированных скриптов) — [скачать с blender.org](https://www.blender.org/download/)
- Ключ **`GEMINI_API_KEY`** — [получить в Google AI Studio](https://aistudio.google.com/apikey)

### 2. Установка и настройка

> **Перед стартом:** убедитесь, что вы открыли терминал именно в папке, где лежит `package.json` (проверьте командой `dir` или `ls` — если при распаковке архива внутри появилась подпапка `blender-python-chatbot`, перейдите в неё через `cd blender-python-chatbot`).

#### Шаг 1 — Настройка PowerShell (только для Windows, один раз)

Если PowerShell выдаёт ошибку `npm.ps1 — выполнение сценариев отключено в этой системе`, разрешите запуск локальных скриптов:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

*(На запрос подтверждения введите `Y` и нажмите `Enter`. Либо используйте обычную командную строку `cmd` / команды `npm.cmd`.)*

#### Шаг 2 — Установка зависимостей

```bash
npm install
```

#### Шаг 3 — Создание файла `.env` с ключом API

Даже если файл `.env.example` отсутствует (например, скрылся при загрузке на GitHub), создайте `.env` напрямую в корне проекта:

- **Windows (PowerShell):**
  ```powershell
  "GEMINI_API_KEY=YOUR_GEMINI_API_KEY`r`nPORT=3000" | Set-Content .env -Encoding ascii
  ```
  *(или откройте `notepad .env` и вставьте строки вручную)*

- **macOS / Linux:**
  ```bash
  printf 'GEMINI_API_KEY="YOUR_GEMINI_API_KEY"\nPORT=3000\n' > .env
  ```

### 3. Запуск

**Режим разработки** (Express + Vite middleware на одном порту):

```bash
npm run dev
```

**Production-сборка и запуск:**

```bash
npm run build
npm start
```

После запуска откройте в браузере [`http://localhost:3000`](http://localhost:3000).

---

## Как запустить скрипт в Blender

<details>
<summary><b>Способ 1 — через интерфейс Blender (рекомендуется)</b></summary>

1. Скачайте `.py` файл кнопкой **«Скачать .py»** или скопируйте код.
2. Откройте Blender и перейдите на вкладку **Scripting** в верхней панели.
3. Нажмите **New** (или **Open** для скачанного файла) и вставьте код.
4. Нажмите **Run Script** или горячую клавишу **`Alt + P`**.
5. Переключитесь в режим **Material Preview** / **Rendered** (`Z`) и нажмите **`Space`** для воспроизведения анимации.

</details>

<details>
<summary><b>Способ 2 — из командной строки (Headless / CLI)</b></summary>

```bash
blender --background --python blender_model_script.py
```

Или с открытием графического окна и автозапуском построения сцены:

```bash
blender --python blender_model_script.py
```

</details>

---

## Примеры запросов для генерации

> *«Промышленный трехколесный робот-тележка с грузовой платформой, фарами, PBR-материалами и анимацией движения»*

> *«Авиационный турбореактивный двигатель в разрезе с лопатками турбины, медными трубками и вращением ротора»*

> *«Роботизированный манипулятор с 6 осями, захватом и цикличной анимацией перекладки детали»*

После первой генерации вы можете дорабатывать сцену уточнениями вроде:
- *«Сделай корпус матового графитового цвета и добавь фаски 3 мм на все ребра»*
- *«Добавь защитную рамку над задними колесами и замедли анимацию в два раза»*

---

## Серверный API

### `POST /api/blender-chat`

Принимает историю диалога и возвращает поток событий **Server-Sent Events (`text/event-stream`)**.

<details>
<summary><b>Формат запроса и ответа</b></summary>

**Запрос (`application/json`):**

## Поддержать проект

<div align="center">

Если проект оказался полезным и помог ускорить работу в Blender — вы можете поддержать автора на **Boosty**:

<a href="https://boosty.to/yadmankoh">
  <img src="https://img.shields.io/badge/Поддержать_на-Boosty-F15F2C?style=for-the-badge&logo=boosty&logoColor=white" alt="Поддержать на Boosty" />
</a>

[`boosty.to/yadmankoh`](https://boosty.to/yadmankoh)

</div>

```json
{
  "messages": [
    {
      "role": "user",
      "text": "Сделай минималистичную настольную лампу на шарнирах с теплым светом"
    }
  ]
}
```

**Поток ответа (`text/event-stream`):**

```text
data: {"delta":"Описание сцены...\n\n```python\nimport bpy\n..."}

data: {"done":true}
```

В случае ошибки возвращается JSON-объект вида `{"error":"..."}`.

</details>

---

## Скрипты `npm`

| Команда | Назначение |
| :--- | :--- |
| `npm run dev` | Запуск Express + Vite dev-сервера на порту `3000` |
| `npm run build` | Сборка клиентского бандла в директорию `dist/` |
| `npm start` | Запуск production-сервера с раздачей статики из `dist/` |
| `npm run lint` | Проверка типов TypeScript (`tsc --noEmit`) |

## Поддержать проект

<div align="center">

Если проект оказался полезным и помог ускорить работу в Blender — вы можете поддержать автора на **Boosty**:

<a href="https://boosty.to/yadmankoh">
  <img src="https://img.shields.io/badge/Поддержать_на-Boosty-F15F2C?style=for-the-badge&logo=boosty&logoColor=white" alt="Поддержать на Boosty" />
</a>

[`boosty.to/yadmankoh`](https://boosty.to/yadmankoh)

</div>
