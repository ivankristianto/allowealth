-- Custom SQL migration file, put your code below! --
CREATE TRIGGER audit_passkey_enrollment
AFTER INSERT ON passkey
BEGIN
  INSERT INTO audit_logs (id, workspace_id, user_id, action, entity_type, entity_id)
  SELECT 'passkey-enrollment:' || NEW.id, workspace_id, id, 'create', 'passkey', NEW.id
  FROM users
  WHERE id = NEW.userId
  ON CONFLICT(id) DO NOTHING;
END;
