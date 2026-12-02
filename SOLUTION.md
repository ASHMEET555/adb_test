# Adbrew TODO

![Creating a TODO from the form and seeing it appear in the list](<adbrew (1).gif>)

## Overview

The assignment started as a small full-stack TODO application where the React frontend rendered hardcoded data and the `/todos/` API endpoints returned placeholder responses instead of interacting with the existing MongoDB connection.

I completed the end-to-end flow so that a TODO entered in the browser is validated by Django, persisted through PyMongo into MongoDB, and then returned to React and rendered in the list.

The final request path is:

**Browser → React → Django REST API → PyMongo → MongoDB**

The application runs as three Docker Compose services: the React development server, the Django API, and MongoDB.

| Layer | Technology |
|---|---|
| Frontend | React 17, Hooks, native `fetch` |
| Backend | Django 3.0.5 + Django REST framework |
| Database | MongoDB 4.4 |
| Driver | PyMongo 3.11.2 |
| Runtime | Docker Compose |

---

## 1. Problem → Solution

The starter implementation had the UI structure in place, but the frontend and backend were not connected to the database.

| Area | Initial state | Final implementation |
|---|---|---|
| TODO list | Two hardcoded React entries | Loaded from `GET /todos/` |
| Create TODO | Form did not persist data | `POST /todos/` persists the TODO |
| Database | PyMongo client already existed but was unused by the endpoints | `test_db.todos` is used for reads/writes |
| API | `GET` and `POST` returned `{}` | REST responses with `200`, `201`, and `400` |
| Validation | No server-side validation | Missing, non-string, and blank descriptions rejected |
| Frontend state | Static content | `useState` + `useEffect` + API-driven rendering |
| Form behavior | Browser form submission | Async API request without page reload |

The implementation was deliberately completed layer by layer: first the database-backed GET path, then POST and validation, followed by the React list and finally the React form.

---

## 2. Architecture

The application follows a simple three-tier flow:

```mermaid
flowchart LR
    Browser["Browser"]

    subgraph Docker["Docker Compose"]
        direction LR
        subgraph App["app container"]
            React["React 17<br/>Development Server :3000"]
        end

        subgraph API["api container"]
            direction TB
            Django["Django REST API :8000"]
            PyMongo["PyMongo Client"]
            Django --> PyMongo
        end

        subgraph Database["mongo container"]
            Mongo[("MongoDB 4.4<br/>test_db.todos")]
        end

        React -->|"HTTP GET / POST"| Django
        PyMongo -->|"mongodb://mongo:27017"| Mongo
    end

    Browser -->|"localhost:3000"| React

    HostSrc[("Host src/")]
    HostDB[("Host src/db/")]

    HostSrc -.->|"Bind mount"| React
    HostSrc -.->|"Bind mount"| Django
    HostDB -.->|"Persistent data mount"| Mongo
```

The three runtime components are started by Docker Compose.

- The **React container** serves the frontend on port `3000`.
- The **Django container** exposes the REST API on port `8000`.
- The **MongoDB container** stores the TODO documents.
- React communicates with Django over HTTP; React never accesses MongoDB directly.
- Django uses the existing PyMongo client to access `test_db.todos`.
- Inside Docker Compose, MongoDB is reached using the service hostname `mongo`, so the connection becomes `mongodb://mongo:27017`.

This separation keeps database access behind the API boundary. The browser only needs to understand the HTTP API contract, while persistence and validation remain backend responsibilities.

### Docker networking

There is an important distinction between host and container networking.

From the browser:

```text
localhost:3000 → React
localhost:8000 → Django
```

From inside the Django container:

```text
mongo:27017 → MongoDB
```

`localhost` inside the Django container would refer to the Django container itself, not the MongoDB container. Docker Compose provides service discovery through the `mongo` hostname.

The repository's `src/` directory is bind-mounted into the application and API containers, while `src/db/` is mounted for MongoDB's data directory. [docker-compose.yml](docker-compose.yml) starts all three services from the image built by the [Dockerfile](Dockerfile).

### End-to-end flow

```mermaid
sequenceDiagram
  participant User
  participant React
  participant API as Django
  participant DB as MongoDB

  User->>React: Open the page
  React->>API: GET /todos/
  API->>DB: find test_db.todos
  DB-->>API: documents
  API-->>React: 200 JSON array
  React-->>User: Render descriptions

  User->>React: Submit a description
  React->>API: POST /todos/
  API->>API: Reject blank input or accept it
  API->>DB: insert_one when valid
  DB-->>API: document with _id
  API-->>React: 201 or 400
  React->>API: GET /todos/ after 201
  API-->>React: 200 updated array
  React-->>User: New row, no page reload
```

Opening the page runs one GET, and the list is that array. Submit does not navigate. A valid description is inserted and the list is loaded again. A blank description returns `400` and is not stored.

---

## 3. Backend implementation

The `/todos/` route was already registered to `TodoListView` in [urls.py](src/rest/rest/urls.py). The main backend work was to replace the placeholder responses in [views.py](src/rest/rest/views.py) with real MongoDB operations.

### GET `/todos/`

The GET request is responsible for retrieving the current TODO list.

The flow is:

```mermaid
flowchart TD
  getReq["GET /todos/"] --> view[TodoListView]
  view --> find["db todos find"]
  find --> docs[MongoDB documents]
  docs --> serialize["serialize_todo"]
  serialize --> ok["200 JSON array"]
```

The core implementation is:

```python
documents = db["todos"].find()
items = [serialize_todo(document) for document in documents]
return Response(items, status=status.HTTP_200_OK)
```

`find()` retrieves the documents from the `todos` collection. Each MongoDB document is passed through `serialize_todo()` before being returned.

This serialization step is necessary because MongoDB uses BSON-specific types such as `ObjectId`, while the HTTP API needs to return JSON-compatible data.

The response therefore exposes:

```json
[
  {
    "id": "65...",
    "description": "buy milk",
    "createdAt": "2026-12-02T..."
  }
]
```

If there are no documents, the API returns an empty array:

```json
[]
```

rather than the placeholder `{}` from the starter implementation.

### POST `/todos/`

POST handles creation of a new TODO.

The request lifecycle is:

```mermaid
flowchart TD
  postReq["POST /todos/"] --> readDesc[Read description]
  readDesc --> validate[Validate input]
  validate -->|invalid| rejected["400 and no insert"]
  validate -->|valid| insert["insert_one"]
  insert --> created["201 Created"]
```

The server first validates the `description`.

The following cases are rejected:

- field is missing
- value is not a string
- value contains only whitespace

Invalid requests return:

```json
{
  "error": "description is required"
}
```

with HTTP `400 Bad Request`. Nothing is written to MongoDB.

A valid request is stored and returned:

```python
description = description.strip()
document = {
    "description": description,
    "created_at": datetime.utcnow(),
}
db["todos"].insert_one(document)
return Response(serialize_todo(document), status=status.HTTP_201_CREATED)
```

`insert_one()` assigns `_id`. `serialize_todo()` sends that id as a string field named `id`, and sends `created_at` as `createdAt`. The response status is `201 Created`. The body is `Content-Type: application/json`.

| Method | Endpoint | Request | Success |
|---|---|---|---|
| GET | `/todos/` | None | `200 OK` — TODO array |
| POST | `/todos/` | JSON `description` | `201 Created` — created TODO |

---

## 4. Frontend implementation

[App.js](src/app/src/App.js) is a function component. `useEffect` calls `loadTodos()` once on mount. That helper uses `fetch` against `http://localhost:8000/todos/` and stores the array. The list is rendered with `todos.map` and `key={todo.id}`.

Submit calls `preventDefault`, so the browser does not reload. The body is `JSON.stringify({ description })`. A `400` shows the API error under the field. Success clears the input and calls `loadTodos()` again. The button stays disabled while the request is in flight.

```javascript
function handleSubmit(event) {
  event.preventDefault();
  // POST { description }, then loadTodos() on success
}
```

---

## 5. Setup

The original image would not build on current Debian 12 and Node 18. These were compatibility fixes, not a framework upgrade. Detail is in [SETUP_LOG.md](SETUP_LOG.md).

| Issue | Resolution |
|---|---|
| MongoDB 4.4 needs `libssl1.1` | Install the Debian 11 package before `mongodb-org` |
| `easy_install` is gone | `python -m pip` |
| Pip 24.1+ rejects `celery==5.0.5` | Cap pip below 24.1 |
| Node 18 and PostCSS 8.1.9 | [yarn.lock](src/app/yarn.lock) selects PostCSS 8.5.34 |
| Webpack 4 MD4 on OpenSSL 3 | `NODE_OPTIONS=--openssl-legacy-provider` on `app` |

`ADBREW_CODEBASE_PATH` must point at the repository `src` directory in the same shell used to run Compose.

---

## 6. Verification

Checked by hand against the running containers. No automated suite was added.

- Compose started `app`, `api`, and `mongo`.
- `GET /todos/` returned `[]` before any insert, then the saved rows after POST.
- A real description returned `201`. A blank description returned `400` and was not stored.
- The React page listed those rows. Submitting the form added one without leaving `localhost:3000`. An empty submit showed `description is required`.

| Commit | Change |
|---|---|
| [`e88fb3b`](https://github.com/ASHMEET555/adb_test/commit/e88fb3b162a324c00ed5af29fed730cc9ea33bfc) | Docker and dependency compatibility |
| [`b6b455b`](https://github.com/ASHMEET555/adb_test/commit/b6b455b12c4e4cb747894186261d3edec2b6764d) | MongoDB-backed GET |
| [`275fb06`](https://github.com/ASHMEET555/adb_test/commit/275fb06940184c9aeb15c28bb2c2d4d04f684b82) | POST and validation |
| [`8f07475`](https://github.com/ASHMEET555/adb_test/commit/8f0747593a55ed6d43939b5637f808c2037225c7) | React list from the API |
| [`47174cb`](https://github.com/ASHMEET555/adb_test/commit/47174cbe6709e27e6ff3f909f8c2a4566481b3df) | React form, then refresh |
