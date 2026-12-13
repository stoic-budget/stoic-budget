'use client';
import {
  Alert,
  Box,
  Button,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormGroup,
  IconButton,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import CircularProgress from '@mui/material/CircularProgress';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pencil } from '@/app/components/icons';
import { Checkbox } from '@/app/components/ui/checkbox';
import { useIntlayer, useLocale } from '@/app/i18n';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDate } from '@/app/lib/user-format-store';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import apiClient from '../../lib/api';
import { queryKeys } from '../../lib/query-keys';
import { InstanceSignInCards } from './components/InstanceSignInCards';
import { USER_ROW_SKELETON_KEYS, UserRowSkeleton } from './components/UserRowSkeleton';
import { type AdminPermission, usePermissionOptions } from './hooks/usePermissionOptions';

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  permissions: string[] | null;
  createdAt: string;
}

type UserRole = NonNullable<ContractInput<'UpdateUserBody'>['role']>;

const USER_ROLES: readonly UserRole[] = ['admin', 'user', 'viewer'];
const isUserRole = (value: string): value is UserRole => USER_ROLES.some(role => role === value);

export default function UsersManagementPage() {
  const t = useIntlayer('adminUsersPage');
  const { locale } = useLocale();
  const ALL_PERMISSIONS = usePermissionOptions();

  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [permissionsDialogOpen, setPermissionsDialogOpen] = useState(false);
  const [selectedPermissions, setSelectedPermissions] = useState<AdminPermission[]>([]);
  const [saving, setSaving] = useState(false);

  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();

  const usersQuery = useQuery({
    queryKey: queryKeys.adminUsers(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/users', signal, contract: 'AdminUserList' }),
    enabled: Boolean(workspaceId),
  });

  const users = usersQuery.data ?? [];
  const loadUsers = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers(workspaceId) });
  };

  const handleEditPermissions = async (user: User) => {
    await (async () => {
      const permissions = await apiQueryDecoded({
        url: `/users/${user.id}/permissions`,
        contract: 'UserPermissions',
      });
      setSelectedPermissions(permissions.customPermissions);
      setEditingUser(user);
      setPermissionsDialogOpen(true);
    })().catch(async (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      setError(error.response?.data?.message || t.errors.loadPermissions.value);
    });
  };

  const handleSavePermissions = async () => {
    if (!editingUser) {
      return;
    }

    setSaving(true);

    await (async () => {
      await apiClient.put(`/users/${editingUser.id}/permissions`, {
        permissions: selectedPermissions,
      } satisfies ContractInput<'UpdatePermissionsBody'>);
      setPermissionsDialogOpen(false);
      setEditingUser(null);
      loadUsers();
    })()
      .catch(async (err: unknown) => {
        const error = err as { response?: { data?: { message?: string } } };
        setError(error.response?.data?.message || t.errors.savePermissions.value);
      })
      .finally(async () => {
        setSaving(false);
      });
  };

  const handleResetPermissions = async () => {
    if (!editingUser) {
      return;
    }

    setSaving(true);

    await (async () => {
      await apiClient.post(`/users/${editingUser.id}/permissions/reset`);
      setPermissionsDialogOpen(false);
      setEditingUser(null);
      loadUsers();
    })()
      .catch(async (err: unknown) => {
        const error = err as { response?: { data?: { message?: string } } };
        setError(error.response?.data?.message || t.errors.resetPermissions.value);
      })
      .finally(async () => {
        setSaving(false);
      });
  };

  const closePermissions = () => {
    setPermissionsDialogOpen(false);
    setEditingUser(null);
  };

  const handleTogglePermission = (permission: AdminPermission) => {
    setSelectedPermissions(prev =>
      prev.includes(permission) ? prev.filter(p => p !== permission) : [...prev, permission],
    );
  };

  const handleUpdateRole = async (userId: string, newRole: UserRole) => {
    await (async () => {
      await apiClient.put(`/users/${userId}`, {
        role: newRole,
      } satisfies ContractInput<'UpdateUserBody'>);
      loadUsers();
    })().catch(async (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      setError(error.response?.data?.message || t.errors.updateRole.value);
    });
  };

  const handleToggleActive = async (user: User) => {
    await (async () => {
      await apiClient.put(`/users/${user.id}`, {
        isActive: !user.isActive,
      } satisfies ContractInput<'UpdateUserBody'>);
      loadUsers();
    })().catch(async (err: unknown) => {
      const error = err as { response?: { data?: { message?: string } } };
      setError(error.response?.data?.message || t.errors.updateStatus.value);
    });
  };

  const filteredUsers = users.filter(
    u =>
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        {t.title}
      </Typography>

      <InstanceSignInCards />

      <Paper sx={{ mt: 3 }}>
        <Box sx={{ p: 3 }}>
          {(error || usersQuery.isError) && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error ?? t.errors.loadUsers.value}
            </Alert>
          )}

          <Box sx={{ display: 'flex', gap: 2, mb: 3, alignItems: 'center' }}>
            <TextField
              label={t.search.value}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              sx={{ flexGrow: 1 }}
            />
            <Button variant="outlined" onClick={loadUsers} disabled={usersQuery.isFetching}>
              {t.refresh}
            </Button>
          </Box>

          {usersQuery.isPending ? (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>{t.table.email}</TableCell>
                    <TableCell>{t.table.name}</TableCell>
                    <TableCell>{t.table.role}</TableCell>
                    <TableCell>{t.table.status}</TableCell>
                    <TableCell>{t.table.permissions}</TableCell>
                    <TableCell>{t.table.createdAt}</TableCell>
                    <TableCell>{t.table.actions}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {USER_ROW_SKELETON_KEYS.map(key => (
                    <UserRowSkeleton key={key} />
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            // Мутации перезагружают список в фоне: таблица остаётся на месте.
            <TableContainer
              sx={{ opacity: usersQuery.isFetching ? 0.6 : 1, transition: 'opacity 150ms ease' }}
            >
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>{t.table.email}</TableCell>
                    <TableCell>{t.table.name}</TableCell>
                    <TableCell>{t.table.role}</TableCell>
                    <TableCell>{t.table.status}</TableCell>
                    <TableCell>{t.table.permissions}</TableCell>
                    <TableCell>{t.table.createdAt}</TableCell>
                    <TableCell>{t.table.actions}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredUsers.map(user => (
                    <TableRow key={user.id}>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>{user.name}</TableCell>
                      <TableCell>
                        <FormControl size="small" sx={{ minWidth: 120 }}>
                          <Select
                            value={user.role}
                            SelectDisplayProps={{
                              'aria-label': `${t.table.role.value}: ${user.email}`,
                            }}
                            onChange={e => {
                              if (isUserRole(e.target.value))
                                void handleUpdateRole(user.id, e.target.value);
                            }}
                          >
                            <MenuItem value="admin">{t.roles.admin}</MenuItem>
                            <MenuItem value="user">{t.roles.user}</MenuItem>
                            <MenuItem value="viewer">{t.roles.viewer}</MenuItem>
                          </Select>
                        </FormControl>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={user.isActive ? t.status.active : t.status.inactive}
                          color={user.isActive ? 'success' : 'default'}
                          size="small"
                          onClick={() => handleToggleActive(user)}
                          sx={{ cursor: 'pointer' }}
                        />
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={user.permissions?.length || t.permissionsChip.default.value}
                          color={user.permissions?.length ? 'primary' : 'default'}
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        {formatStoredDate(user.createdAt, resolveLocaleTag(locale))}
                      </TableCell>
                      <TableCell>
                        <IconButton
                          size="small"
                          onClick={() => handleEditPermissions(user)}
                          title={t.tooltips.managePermissions.value}
                        >
                          <Pencil size={18} />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      </Paper>

      <Dialog open={permissionsDialogOpen} onClose={closePermissions} maxWidth="md" fullWidth>
        <DialogTitle>
          {t.dialog.titlePrefix.value}: {editingUser?.name} ({editingUser?.email})
        </DialogTitle>
        <DialogContent>
          <Box sx={{ mt: 2 }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                mb: 2,
              }}
            >
              {t.dialog.rolePrefix.value}: <strong>{editingUser?.role}</strong>.{' '}
              {t.dialog.subtitleSuffix}
            </Typography>
            <FormGroup>
              {ALL_PERMISSIONS.map(perm => (
                <FormControlLabel
                  key={perm.value}
                  control={
                    <Checkbox
                      checked={selectedPermissions.includes(perm.value)}
                      onChange={() => handleTogglePermission(perm.value)}
                    />
                  }
                  label={perm.label}
                />
              ))}
            </FormGroup>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleResetPermissions} disabled={saving} color="warning">
            {t.dialog.resetDefaults}
          </Button>
          <Button onClick={closePermissions} disabled={saving}>
            {t.dialog.cancel}
          </Button>
          <Button onClick={handleSavePermissions} variant="contained" disabled={saving}>
            {saving ? <CircularProgress size={20} color="inherit" /> : t.dialog.save}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
