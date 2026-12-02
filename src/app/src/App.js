import { useEffect, useState } from 'react';
import './App.css';

const TODOS_URL = 'http://localhost:8000/todos/';

function loadTodos() {
  return fetch(TODOS_URL).then((response) => {
    if (!response.ok) {
      throw new Error('Failed to load todos');
    }
    return response.json();
  });
}

export function App() {
  const [todos, setTodos] = useState([]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let ignore = false;

    loadTodos()
      .then((items) => {
        if (!ignore) {
          setTodos(items);
        }
      })
      .catch(() => {
        if (!ignore) {
          setTodos([]);
        }
      });

    return () => {
      ignore = true;
    };
  }, []);

  function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    fetch(TODOS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description }),
    })
      .then((response) => response.json().then((body) => ({ response, body })))
      .then(({ response, body }) => {
        if (response.status === 400) {
          setError(body.error || 'description is required');
          return;
        }
        if (!response.ok) {
          throw new Error('Failed to create todo');
        }
        setDescription('');
        return loadTodos().then(setTodos);
      })
      .catch(() => {
        setError('Could not save the TODO.');
      })
      .finally(() => {
        setSubmitting(false);
      });
  }

  return (
    <div className="App">
      <div>
        <h1>List of TODOs</h1>
        <ul>
          {todos.map((todo) => (
            <li key={todo.id}>{todo.description}</li>
          ))}
        </ul>
      </div>
      <div>
        <h1>Create a ToDo</h1>
        <form onSubmit={handleSubmit}>
          <div>
            <label htmlFor="todo">ToDo: </label>
            <input
              id="todo"
              type="text"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          {error ? <div>{error}</div> : null}
          <div style={{ marginTop: '5px' }}>
            <button type="submit" disabled={submitting}>
              Add ToDo!
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default App;
