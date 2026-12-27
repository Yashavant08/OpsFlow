export default function LoginCard({
  username,
  password,
  authError,
  onUsernameChange,
  onPasswordChange,
  onSubmit,
}) {
  return (
    <div
      style={{
        maxWidth: 380,
        margin: "60px auto",
        padding: 24,
        border: "1px solid #ddd",
        borderRadius: 8,
      }}
    >
      <h2>Command Center Login</h2>
      <form
        onSubmit={onSubmit}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        <input
          type="text"
          placeholder="Username"
          value={username}
          onChange={(e) => onUsernameChange(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          required
        />
        <button type="submit">Sign In</button>
        {authError && (
          <p style={{ color: "crimson", margin: 0 }}>{authError}</p>
        )}
      </form>
    </div>
  );
}