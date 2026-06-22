// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. UTILITY HELPERS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const getToken = () => localStorage.getItem('token');
const setToken = (t) => localStorage.setItem('token', t);
const removeToken = () => localStorage.removeItem('token');
const getUser = () => {
  try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
};
const setUser = (u) => localStorage.setItem('user', JSON.stringify(u));
const removeUser = () => localStorage.removeItem('user');

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 2. API CLIENT (with interceptors)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const api = axios.create({
  baseURL: 'http://localhost:5000/api',
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      removeToken();
      removeUser();
      window.dispatchEvent(new Event('auth-change'));
    }
    return Promise.reject(err);
  }
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 3. TOAST SYSTEM (global)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let toastListeners = [];

const toast = (message, type = 'info') => {
  toastListeners.forEach(fn => fn(message, type));
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 4. AUTH CONTEXT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const AuthContext = React.createContext(null);

const AuthProvider = ({ children }) => {
  const [user, setUserState] = React.useState(getUser());
  const [loading, setLoading] = React.useState(true);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token, user: u } = res.data;
    setToken(token);
    setUser(u);
    setUserState(u);
    toast('Logged in successfully!', 'success');
    return u;
  };

  const register = async (username, email, password) => {
    const res = await api.post('/auth/register', { username, email, password });
    const { token, user: u } = res.data;
    setToken(token);
    setUser(u);
    setUserState(u);
    toast('Account created!', 'success');
    return u;
  };

  const logout = () => {
    removeToken();
    removeUser();
    setUserState(null);
    toast('Logged out', 'info');
  };

  const checkAuth = async () => {
    try {
      const token = getToken();
      if (!token) { setLoading(false); return; }
      const res = await api.get('/auth/me');
      const u = res.data;
      setUser(u);
      setUserState(u);
    } catch {
      removeToken();
      removeUser();
      setUserState(null);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    checkAuth();
    const handler = () => { const u = getUser(); setUserState(u); };
    window.addEventListener('auth-change', handler);
    return () => window.removeEventListener('auth-change', handler);
  }, []);

  const value = { user, loading, login, register, logout, checkAuth };

  return (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  );
};

const useAuth = () => {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 5. TASK SERVICE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const taskService = {
  getAll: (params) => api.get('/tasks', { params }).then(r => r.data),
  getById: (id) => api.get(`/tasks/${id}`).then(r => r.data),
  create: (data) => api.post('/tasks', data).then(r => r.data),
  update: (id, data) => api.put(`/tasks/${id}`, data).then(r => r.data),
  delete: (id) => api.delete(`/tasks/${id}`).then(r => r.data),
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 6. TASK CONTEXT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const TaskContext = React.createContext(null);

const TaskProvider = ({ children }) => {
  const [tasks, setTasks] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [pagination, setPagination] = React.useState({
    page: 1,
    limit: 5,
    total: 0,
    pages: 0,
  });
  const [filters, setFilters] = React.useState({
    status: '',
    search: '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });

  const fetchTasks = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page: pagination.page,
        limit: pagination.limit,
        status: filters.status || undefined,
        search: filters.search || undefined,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      };
      const data = await taskService.getAll(params);
      setTasks(data.tasks);
      setPagination(prev => ({ ...prev, total: data.total, pages: data.pages }));
    } catch (err) {
      toast(err.response?.data?.message || 'Failed to fetch tasks', 'error');
    } finally {
      setLoading(false);
    }
  }, [pagination.page, pagination.limit, filters]);

  React.useEffect(() => { fetchTasks(); }, [fetchTasks]);

  const createTask = async (data) => {
    try {
      const newTask = await taskService.create(data);
      setTasks(prev => [newTask, ...prev]);
      toast('Task created!', 'success');
      fetchTasks(); // refresh pagination counts
      return newTask;
    } catch (err) {
      toast(err.response?.data?.message || 'Failed to create task', 'error');
      throw err;
    }
  };

  const updateTask = async (id, data) => {
    try {
      const updated = await taskService.update(id, data);
      setTasks(prev => prev.map(t => t._id === id ? updated : t));
      toast('Task updated!', 'success');
      return updated;
    } catch (err) {
      toast(err.response?.data?.message || 'Failed to update task', 'error');
      throw err;
    }
  };

  const deleteTask = async (id) => {
    try {
      await taskService.delete(id);
      setTasks(prev => prev.filter(t => t._id !== id));
      toast('Task deleted', 'info');
      fetchTasks(); // refresh pagination
    } catch (err) {
      toast(err.response?.data?.message || 'Failed to delete task', 'error');
      throw err;
    }
  };

  const changePage = (page) => {
    setPagination(prev => ({ ...prev, page }));
  };

  const changeFilters = (newFilters) => {
    setFilters(prev => ({ ...prev, ...newFilters }));
    setPagination(prev => ({ ...prev, page: 1 }));
  };

  const value = {
    tasks,
    loading,
    pagination,
    filters,
    createTask,
    updateTask,
    deleteTask,
    changePage,
    changeFilters,
    fetchTasks,
  };

  return (
    <TaskContext.Provider value={value}>{children}</TaskContext.Provider>
  );
};

const useTasks = () => {
  const ctx = React.useContext(TaskContext);
  if (!ctx) throw new Error('useTasks must be used within TaskProvider');
  return ctx;
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 7. TOAST COMPONENT (consumer)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const ToastContainer = () => {
  const [messages, setMessages] = React.useState([]);

  React.useEffect(() => {
    const fn = (msg, type) => {
      const id = Date.now() + Math.random();
      setMessages(prev => [...prev, { id, msg, type }]);
      setTimeout(() => {
        setMessages(prev => prev.filter(m => m.id !== id));
      }, 4000);
    };
    toastListeners.push(fn);
    return () => { toastListeners = toastListeners.filter(f => f !== fn); };
  }, []);

  if (messages.length === 0) return null;

  return (
    <div className="toast-container">
      {messages.map(({ id, msg, type }) => (
        <div key={id} className={`toast toast-${type}`}>
          <i className={`fas fa-${type === 'error' ? 'exclamation-circle' : type === 'success' ? 'check-circle' : 'info-circle'}`}></i>
          {msg}
        </div>
      ))}
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 8. TASK FORM (Modal)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const TaskFormModal = ({ isOpen, onClose, task, onSave }) => {
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [status, setStatus] = React.useState('pending');
  const [errors, setErrors] = React.useState({});

  React.useEffect(() => {
    if (task) {
      setTitle(task.title || '');
      setDescription(task.description || '');
      setStatus(task.status || 'pending');
    } else {
      setTitle('');
      setDescription('');
      setStatus('pending');
    }
    setErrors({});
  }, [task, isOpen]);

  const validate = () => {
    const e = {};
    if (!title.trim()) e.title = 'Title is required';
    if (title.trim().length < 2) e.title = 'Title must be at least 2 characters';
    return e;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    onSave({ title: title.trim(), description: description.trim(), status });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3><i className="fas fa-tasks"></i> {task ? 'Edit Task' : 'New Task'}</h3>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Title *</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Enter task title" />
            {errors.title && <div className="form-error">{errors.title}</div>}
          </div>
          <div className="form-group">
            <label>Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional description" />
          </div>
          <div className="form-group">
            <label>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="pending">Pending</option>
              <option value="in-progress">In-Progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">
              <i className="fas fa-save"></i> {task ? 'Update' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 9. TASK LIST ITEM
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const TaskItem = ({ task, onEdit, onDelete, onStatusChange }) => {
  const statusClass = `status-${task.status}`;
  const badgeClass = `badge-${task.status}`;

  return (
    <div className={`task-item ${statusClass}`}>
      <div className="task-info">
        <div className="task-title">{task.title}</div>
        {task.description && <div className="task-desc">{task.description}</div>}
        <div className="task-meta">
          <span className={`badge ${badgeClass}`}>{task.status.replace('-', ' ')}</span>
          <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
            <i className="far fa-calendar-alt"></i> {new Date(task.createdAt).toLocaleDateString()}
          </span>
        </div>
      </div>
      <div className="task-actions">
        <select value={task.status} onChange={(e) => onStatusChange(task._id, e.target.value)} className="btn btn-sm btn-outline" style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>
          <option value="pending">Pending</option>
          <option value="in-progress">In-Progress</option>
          <option value="completed">Completed</option>
        </select>
        <button className="btn btn-sm btn-outline" onClick={() => onEdit(task)}>
          <i className="fas fa-edit"></i>
        </button>
        <button className="btn btn-sm btn-danger" onClick={() => onDelete(task._id)}>
          <i className="fas fa-trash"></i>
        </button>
      </div>
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 10. TASK LIST (with filters + pagination)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const TaskList = () => {
  const {
    tasks,
    loading,
    pagination,
    filters,
    changePage,
    changeFilters,
    updateTask,
    deleteTask,
  } = useTasks();
  const { page, limit, total, pages } = pagination;

  const [editingTask, setEditingTask] = React.useState(null);
  const [isModalOpen, setIsModalOpen] = React.useState(false);

  const handleEdit = (task) => {
    setEditingTask(task);
    setIsModalOpen(true);
  };

  const handleSave = async (data) => {
    if (editingTask) {
      await updateTask(editingTask._id, data);
    } else {
      const { createTask } = useTasks();
      await createTask(data);
    }
    setEditingTask(null);
  };

  const handleStatusChange = async (id, status) => {
    await updateTask(id, { status });
  };

  const handleDelete = async (id) => {
    if (window.confirm('Delete this task?')) {
      await deleteTask(id);
    }
  };

  const renderPagination = () => {
    const items = [];
    for (let i = 1; i <= pages; i++) {
      items.push(
        <button key={i} className={i === page ? 'active' : ''} onClick={() => changePage(i)}>{i}</button>
      );
    }
    return (
      <div className="pagination">
        <button onClick={() => changePage(page - 1)} disabled={page <= 1}>
          <i className="fas fa-chevron-left"></i>
        </button>
        {items}
        <button onClick={() => changePage(page + 1)} disabled={page >= pages}>
          <i className="fas fa-chevron-right"></i>
        </button>
        <span className="page-info">
          {total} task{total !== 1 ? 's' : ''}
        </span>
      </div>
    );
  };

  if (loading && tasks.length === 0) {
    return (
      <div className="loading-spinner"><i className="fas fa-spinner"></i></div>
    );
  }

  return (
    <div>
      <div className="task-controls">
        <div className="left">
          <div className="search-box">
            <i className="fas fa-search"></i>
            <input type="text" placeholder="Search tasks..." value={filters.search || ''} onChange={(e) => changeFilters({ search: e.target.value })} />
          </div>
          <select value={filters.status || ''} onChange={(e) => changeFilters({ status: e.target.value })}>
            <option value="">All Status</option>
            <option value="pending">Pending</option>
            <option value="in-progress">In-Progress</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        <div className="right">
          <select value={filters.sortBy} onChange={(e) => changeFilters({ sortBy: e.target.value })}>
            <option value="createdAt">Date Created</option>
            <option value="title">Title</option>
            <option value="status">Status</option>
          </select>
          <select value={filters.sortOrder} onChange={(e) => changeFilters({ sortOrder: e.target.value })}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
          <button className="btn btn-primary" onClick={() => { setEditingTask(null); setIsModalOpen(true); }}>
            <i className="fas fa-plus"></i> New Task
          </button>
        </div>
      </div>

      {tasks.length === 0 ? (
        <div className="empty-state">
          <i className="fas fa-clipboard-list"></i>
          <p>No tasks found. Create your first task!</p>
        </div>
      ) : (
        <div className="task-list">
          {tasks.map((task) => (
            <TaskItem key={task._id} task={task} onEdit={handleEdit} onDelete={handleDelete} onStatusChange={handleStatusChange} />
          ))}
        </div>
      )}

      {pages > 1 && renderPagination()}

      <TaskFormModal isOpen={isModalOpen} onClose={() => { setIsModalOpen(false); setEditingTask(null); }} task={editingTask} onSave={handleSave} />
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 11. AUTH PAGES (Login / Register)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const AuthPage = ({ mode }) => {
  const { login, register } = useAuth();
  const [username, setUsername] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [errors, setErrors] = React.useState({});
  const [loading, setLoading] = React.useState(false);

  const isLogin = mode === 'login';

  const validate = () => {
    const e = {};
    if (!email.trim()) e.email = 'Email is required';
    if (!/\S+@\S+\.\S+/.test(email)) e.email = 'Valid email is required';
    if (!password.trim()) e.password = 'Password is required';
    if (password.length < 6) e.password = 'Password must be at least 6 characters';
    if (!isLogin && !username.trim()) e.username = 'Username is required';
    if (!isLogin && username.length < 2) e.username = 'Username must be at least 2 characters';
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setLoading(true);
    try {
      if (isLogin) {
        await login(email, password);
      } else {
        await register(username, email, password);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Authentication failed';
      setErrors({ general: msg });
      toast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <h2>{isLogin ? 'Welcome Back' : 'Create Account'}</h2>
      <p className="auth-sub">{isLogin ? 'Sign in to manage your tasks' : 'Start organizing your work today'}</p>
      <form onSubmit={handleSubmit}>
        {!isLogin && (
          <div className="form-group">
            <label>Username</label>
            <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="johndoe" />
            {errors.username && <div className="form-error">{errors.username}</div>}
          </div>
        )}
        <div className="form-group">
          <label>Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          {errors.email && <div className="form-error">{errors.email}</div>}
        </div>
        <div className="form-group">
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
          {errors.password && <div className="form-error">{errors.password}</div>}
        </div>
        {errors.general && <div className="form-error" style={{ marginBottom: '1rem' }}>
          <i className="fas fa-exclamation-circle"></i> {errors.general}
        </div>}
        <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} disabled={loading}>
          {loading ? <i className="fas fa-spinner fa-spin"></i> : <>{isLogin ? 'Sign In' : 'Create Account'}</>}
        </button>
      </form>
      <div className="auth-switch">
        {isLogin ? (
          <>Don't have an account? <a onClick={() => window.location.hash = '#register'}>Sign Up</a></>
        ) : (
          <>Already have an account? <a onClick={() => window.location.hash = '#login'}>Sign In</a></>
        )}
      </div>
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 12. MAIN APP
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const App = () => {
  const { user, loading, logout } = useAuth();
  const [route, setRoute] = React.useState(() => {
    const hash = window.location.hash.replace('#', '');
    return hash || (getUser() ? 'dashboard' : 'login');
  });

  React.useEffect(() => {
    const handler = () => {
      const hash = window.location.hash.replace('#', '');
      setRoute(hash || (getUser() ? 'dashboard' : 'login'));
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  React.useEffect(() => {
    if (user) {
      setRoute('dashboard');
      window.location.hash = '#dashboard';
    } else {
      if (route !== 'login' && route !== 'register') {
        setRoute('login');
        window.location.hash = '#login';
      }
    }
  }, [user]);

  if (loading) {
    return (
      <div className="loading-spinner" style={{ minHeight: '60vh' }}>
        <i className="fas fa-spinner"></i>
      </div>
    );
  }

  const renderContent = () => {
    if (!user) {
      if (route === 'register') {
        return <AuthPage mode="register" />;
      }
      return <AuthPage mode="login" />;
    }

    return (
      <>
        <div className="auth-bar">
          <span className="user-info">
            <i className="fas fa-user-circle"></i> {user.username}
          </span>
          <button className="btn btn-danger btn-sm" onClick={logout}>
            <i className="fas fa-sign-out-alt"></i> Logout
          </button>
        </div>
        <TaskList />
      </>
    );
  };

  return (
    <div className="app-wrapper">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
        <h1>
          <i className="fas fa-check-double"></i> TaskFlow
        </h1>
      </header>
      <div className="subtitle">
        <i className="fas fa-arrow-right" style={{ marginRight: '0.5rem', color: '#6366f1' }}></i>
        {user ? 'Manage your tasks efficiently' : 'Sign in to get started'}
      </div>
      {renderContent()}
      <ToastContainer />
    </div>
  );
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 13. BOOT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const Root = () => (
  <AuthProvider>
    <TaskProvider>
      <App />
    </TaskProvider>
  </AuthProvider>
);

const container = document.getElementById('root');
const root = ReactDOM.createRoot(container);
root.render(<Root />);