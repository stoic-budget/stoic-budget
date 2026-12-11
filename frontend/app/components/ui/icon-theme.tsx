import type { Components, Theme } from '@mui/material/styles';
// Adds the date pickers to the theme's component types.
import type {} from '@mui/x-date-pickers/themeAugmentation';
import {
  Calendar,
  CheckCircleOutline,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Info,
  TriangleAlert,
  X,
} from '@/app/components/icons';
import { alertRoot } from './status-theme';

const pickerIcons = {
  openPickerIcon: Calendar,
  leftArrowIcon: ChevronLeft,
  rightArrowIcon: ChevronRight,
  switchViewIcon: ChevronDown,
};

/** The icons MUI draws by itself, in the app's own line set. Select's is in select-menu-theme. */
export const iconComponents: Pick<
  Components<Theme>,
  'MuiAlert' | 'MuiAutocomplete' | 'MuiDatePicker' | 'MuiDateTimePicker'
> = {
  MuiAlert: {
    defaultProps: {
      iconMapping: {
        success: <CheckCircleOutline size="inherit" />,
        info: <Info size="inherit" />,
        warning: <TriangleAlert size="inherit" />,
        error: <CircleAlert size="inherit" />,
      },
      slots: { closeIcon: X },
    },
    styleOverrides: { root: alertRoot },
  },
  MuiAutocomplete: {
    defaultProps: { popupIcon: <ChevronDown size={20} />, clearIcon: <X size={18} /> },
  },
  MuiDatePicker: { defaultProps: { slots: pickerIcons } },
  MuiDateTimePicker: { defaultProps: { slots: pickerIcons } },
};
