import { useEffect, useState } from 'react';
import './App.css';

const TODOS_URL = 'http://localhost:8000/todos/';

export function App() {
  const [todos, setTodos] = useState([]);

  useEffect(() => {
    let ignore = false;

    fetch(TODOS_URL)
      .then((response) => {
        if (!response.ok) {
          throw new Error('Failed to load todos');
        }
        return response.json();
      })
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
        <form>
          <div>
            <label for="todo">ToDo: </label>
            <input type="text" />
          </div>
          <div style={{"marginTop": "5px"}}>
            <button>Add ToDo!</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default App;
