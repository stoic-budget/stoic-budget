import type { Components, Theme } from '@mui/material/styles';
import {
  CheckCircleOutline,
  ChevronDown,
  CircleAlert,
  Info,
  TriangleAlert,
  X,
} from '@/app/components/icons';
import { alertRoot } from './status-theme';

/** The icons MUI draws by itself, in the app's own line set. Select's is in select-menu-theme. */
export const iconComponents: Pick<Components<Theme>, 'MuiAlert' | 'MuiAutocomplete'> = {
  MuiAlert: {
    defaultProps: {
      iconMapping: {
        success: <CheckCircleOutline size="inherit" />,
        info: <Info size="inherit" />,
        warning: <TriangleAlert size="inherit" />,
        error: <CircleAlert size="inherit" />,
      },
    },
    styleOverrides: { root: alertRoot },
  },
  MuiAutocomplete: {
    defaultProps: { popupIcon: <ChevronDown size={20} />, clearIcon: <X size={18} /> },
  },
};
